const express = require('express');
const router = express.Router();
const { randomUUID } = require('crypto');
const db = require('../../../database.js');
const { config } = require('../../config');
const { authMiddleware, adminOnly, requireBranch } = require('../../../middleware/auth');
const { asyncHandler, AppError } = require('../../../middleware/errorHandler');
const { parsePositiveInt, parsePositiveNumber, parseNonNegativeNumber } = require('../../platform/validation');

// POST /api/sales (Create Pending Sales Order — stock deducted at cashier approval)
router.post('/', authMiddleware, requireBranch, asyncHandler(async (req, res) => {
  const {
    branch_id,
    customer_id,
    items,
    idempotency_key,
    paymentMethod,
    payment_reference,
    credit_terms,
    due_date,
    cash_amount,
    mpesa_amount
  } = req.body || {};

  if (!Array.isArray(items) || !items.length) {
    throw new AppError(400, 'EMPTY_CART', 'Cart is empty.');
  }
  if (typeof idempotency_key !== 'string' || !idempotency_key.trim()) {
    throw new AppError(400, 'MISSING_IDEMPOTENCY_KEY', 'Security Error: Idempotency key missing.');
  }

  let saleBranchId;
  if (req.user.role === 'admin') {
    saleBranchId = (branch_id !== undefined && branch_id !== null && branch_id !== '')
      ? parsePositiveInt(branch_id, 'branch_id')
      : (req.user.branch_id ? parsePositiveInt(req.user.branch_id, 'branch_id') : null);
    if (!saleBranchId) {
      throw new AppError(400, 'BRANCH_REQUIRED', 'Valid branch_id is required.');
    }
  } else {
    saleBranchId = req.userBranchId;
  }

  const cashAmt = parseNonNegativeNumber(cash_amount, 'cash_amount', 0);
  const mpesaAmt = parseNonNegativeNumber(mpesa_amount, 'mpesa_amount', 0);

  const finalCustomerId = (typeof customer_id === 'string' && customer_id.trim() !== '') ? customer_id.trim() : null;
  // VAT always comes from server configuration, never from the client request
  const finalVatRate = config.vatRate;
  const paymentStatus = 'pending_payment';
  const cleanRef = (typeof payment_reference === 'string' && payment_reference.trim())
    ? payment_reference.trim().toUpperCase()
    : null;
  const cleanIdempotencyKey = idempotency_key.trim();

  const client = await db.connect();

  try {
    await client.query('BEGIN');

    // 1. Idempotency Check
    const checkExisting = await client.query('SELECT id FROM sales WHERE idempotency_key = $1', [cleanIdempotencyKey]);
    if (checkExisting.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(200).json({ success: true, message: 'Sale already processed', id: checkExisting.rows[0].id });
    }

    // 2. Duplicate transaction code check (skip auto-generated MPESA-* refs)
    if (cleanRef && !['N/A', 'CASH', 'NONE'].includes(cleanRef) && !cleanRef.startsWith('MPESA-')) {
      const dupRef = await client.query(
        `SELECT id FROM sales
         WHERE UPPER(TRIM(payment_reference)) = $1
           AND payment_status <> 'rejected'
           AND status <> 'cancelled'
         LIMIT 1`,
        [cleanRef]
      );
      if (dupRef.rows.length > 0) {
        throw new AppError(
          409,
          'DUPLICATE_PAYMENT_REFERENCE',
          `Transaction code "${cleanRef}" has already been used on Sale #${dupRef.rows[0].id.slice(0, 8).toUpperCase()}.`
        );
      }
    }

    let subtotal = 0;
    const evaluatedItems = [];

    // 3. Validate Items & Available Stock (do NOT deduct yet — deducted on cashier confirm)
    for (const item of items) {
      if (!item || typeof item.productId !== 'string' || !item.productId.trim()) {
        throw new AppError(400, 'INVALID_PRODUCT', 'Each item must include a valid productId.');
      }
      const qty = parsePositiveNumber(item.quantity, 'quantity');

      const prodResult = await client.query(
        'SELECT id, name, price FROM products WHERE id = $1',
        [item.productId]
      );
      if (!prodResult.rows.length) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
      }
      const product = prodResult.rows[0];

      const stockResult = await client.query(
        'SELECT stock FROM branch_stock WHERE product_id = $1 AND branch_id = $2',
        [item.productId, saleBranchId]
      );

      let currentStock = 0;
      if (stockResult.rows.length > 0) {
        currentStock = parseFloat(stockResult.rows[0].stock);
      } else {
        await client.query(
          'INSERT INTO branch_stock (branch_id, product_id, stock) VALUES ($1, $2, 0) ON CONFLICT DO NOTHING',
          [saleBranchId, item.productId]
        );
      }

      if (currentStock < qty) {
        throw new AppError(409, 'INSUFFICIENT_STOCK', `Insufficient stock for ${product.name}. Available: ${currentStock}, Requested: ${qty}`);
      }

      const price = parseFloat(product.price);
      subtotal += price * qty;

      evaluatedItems.push({
        productId: item.productId,
        productName: product.name,
        quantity: qty,
        price
      });
    }

    // 4. Calculate Final Totals
    const vatAmount = finalVatRate > 0 ? Math.round(subtotal * finalVatRate * 100) / 100 : 0;
    const total = Math.round((subtotal + vatAmount) * 100) / 100;
    const saleId = randomUUID();

    // 5. Insert Sale as pending_payment
    await client.query(
      `INSERT INTO sales (
         id, idempotency_key, branch_id, customer_id, subtotal, vat_rate, vat_amount, total,
         paymentmethod, payment_reference, cash_amount, mpesa_amount, credit_terms, due_date,
         payment_status, status, created_by
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'completed',$16)`,
      [
        saleId,
        cleanIdempotencyKey,
        saleBranchId,
        finalCustomerId,
        subtotal,
        finalVatRate,
        vatAmount,
        total,
        paymentMethod || 'cash',
        cleanRef,
        cashAmt,
        mpesaAmt,
        credit_terms || null,
        due_date || null,
        paymentStatus,
        req.user.username
      ]
    );

    // 6. Insert Sale Items
    for (const item of evaluatedItems) {
      await client.query(
        `INSERT INTO sale_items (saleid, productid, productname, quantity, price)
         VALUES ($1,$2,$3,$4,$5)`,
        [saleId, item.productId, item.productName, item.quantity, item.price]
      );
    }

    let customerName = 'Walk-in Customer';
    let customerKra = null;
    if (finalCustomerId) {
      const cRes = await client.query('SELECT name, kra_pin FROM customers WHERE id = $1', [finalCustomerId]);
      if (cRes.rows.length) {
        customerName = cRes.rows[0].name;
        customerKra = cRes.rows[0].kra_pin;
      }
    }

    await client.query('COMMIT');
    res.status(201).json({
      id: saleId,
      timestamp: new Date().toISOString(),
      branch_id: saleBranchId,
      customer_id: finalCustomerId,
      customer_name: customerName,
      customer_kra_pin: customerKra,
      subtotal,
      vat_rate: finalVatRate,
      vat_amount: vatAmount,
      total,
      paymentmethod: paymentMethod || 'cash',
      payment_reference: cleanRef,
      payment_status: paymentStatus,
      cash_amount: cashAmt,
      mpesa_amount: mpesaAmt,
      created_by: req.user.username,
      items: evaluatedItems.map(i => ({
        productid: i.productId,
        productname: i.productName,
        quantity: i.quantity,
        price: i.price
      }))
    });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505' && err.constraint === 'idx_unique_payment_reference') {
      throw new AppError(409, 'DUPLICATE_PAYMENT_REFERENCE', `Transaction code "${cleanRef}" has already been used.`);
    }
    throw err;
  } finally {
    client.release();
  }
}));

// GET /api/sales (Sales History)
router.get('/', authMiddleware, requireBranch, asyncHandler(async (req, res) => {
  const isAdmin = req.user.role === 'admin';

  let sql = `
    SELECT s.*, c.name AS customer_name, c.kra_pin AS customer_kra_pin
    FROM sales s
    LEFT JOIN customers c ON s.customer_id = c.id
  `;
  const params = [];

  if (!isAdmin) {
    sql += ' WHERE s.branch_id = $1';
    params.push(req.userBranchId);
  }

  sql += ' ORDER BY s.timestamp DESC';

  const sales = await db.query(sql, params);

  for (const sale of sales.rows) {
    const items = await db.query('SELECT * FROM sale_items WHERE saleid = $1', [sale.id]);
    sale.items = items.rows;
  }

  res.json(sales.rows);
}));

// PUT /api/sales/:id/branch (Admin: reassign/alter sale branch)
router.put('/:id/branch', authMiddleware, adminOnly, asyncHandler(async (req, res) => {
  const newBranchId = parsePositiveInt(req.body?.branch_id, 'branch_id');
  const result = await db.query('UPDATE sales SET branch_id = $1 WHERE id = $2 RETURNING id', [newBranchId, req.params.id]);
  if (!result.rows.length) {
    throw new AppError(404, 'SALE_NOT_FOUND', 'Sale not found.');
  }
  res.json({ success: true, branch_id: newBranchId });
}));

module.exports = router;