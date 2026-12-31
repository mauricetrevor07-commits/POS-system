const express = require('express');
const router = express.Router();
const db = require('../../../database.js');
const { config } = require('../../config');
const { authMiddleware, requireRole, adminOnly, requireBranch, getUserBranchId } = require('../../../middleware/auth');
const { asyncHandler, AppError } = require('../../../middleware/errorHandler');
const { parsePositiveNumber, parseNonNegativeNumber } = require('../../platform/validation');

// GET /api/payments/pending
router.get('/pending', authMiddleware, requireRole('admin', 'cashier', 'staff'), requireBranch, asyncHandler(async (req, res) => {
  const isAdmin = req.user.role === 'admin';
  const params = [];
  let whereClause = `WHERE s.payment_status = 'pending_payment'`;
  if (!isAdmin) {
    whereClause += ` AND s.branch_id = $1`;
    params.push(req.userBranchId);
  }

  const result = await db.query(`
    SELECT s.*, c.name AS customer_name, c.kra_pin AS customer_kra_pin, b.name AS branch_name
    FROM sales s
    LEFT JOIN customers c ON s.customer_id = c.id
    LEFT JOIN branches b ON s.branch_id = b.id
    ${whereClause}
    ORDER BY s.timestamp DESC
  `, params);

  for (const sale of result.rows) {
    const items = await db.query('SELECT * FROM sale_items WHERE saleid = $1', [sale.id]);
    sale.items = items.rows;
  }
  res.json(result.rows);
}));

// GET /api/payments/credit-alerts
router.get('/credit-alerts', authMiddleware, adminOnly, asyncHandler(async (req, res) => {
  const result = await db.query(`
    SELECT s.*, c.name AS customer_name, c.phone AS customer_phone
    FROM sales s
    LEFT JOIN customers c ON s.customer_id = c.id
    WHERE s.paymentMethod = 'credit' AND s.payment_status != 'rejected' AND s.status != 'settled'
    ORDER BY s.due_date ASC
  `);
  res.json({ all: result.rows, overdue_count: 0, due_today_count: 0 });
}));

// POST /api/payments/mpesa-stk-demo (disabled in production)
router.post('/mpesa-stk-demo', authMiddleware, (req, res) => {
  if (config.isProduction) {
    return res.status(404).json({ error: 'Demo M-Pesa endpoint is disabled in production.', code: 'ENDPOINT_DISABLED' });
  }

  const { phone, amount } = req.body || {};
  if (typeof phone !== 'string' || !phone.trim()) {
    throw new AppError(400, 'INVALID_INPUT', 'Customer phone number and M-Pesa amount are required.');
  }
  const parsedAmount = parsePositiveNumber(amount, 'amount');

  const mockCheckoutId = 'ws_CO_' + Date.now();
  const mockReceipt = 'S' + Math.random().toString(36).substring(2, 10).toUpperCase();

  res.json({
    success: true,
    mode: 'MPESA DEMO',
    MerchantRequestID: '29115-34620562-1',
    CheckoutRequestID: mockCheckoutId,
    ResponseCode: '0',
    ResponseDescription: 'Success. Request accepted for processing',
    CustomerMessage: `STK prompt for KES ${parsedAmount.toFixed(2)} sent to ${phone.trim()}.`,
    simulated_receipt: mockReceipt
  });
});

// PUT /api/payments/:id/approve
router.put('/:id/approve', authMiddleware, requireRole('admin', 'cashier'), asyncHandler(async (req, res) => {
  const saleId = req.params.id;
  const {
    paymentMethod,
    cash_amount = 0,
    mpesa_amount = 0,
    cash_tendered,
    payment_reference = null
  } = req.body || {};

  const cashAmt = parseNonNegativeNumber(cash_amount, 'cash_amount', 0);
  const mpesaAmt = parseNonNegativeNumber(mpesa_amount, 'mpesa_amount', 0);
  const tendered = cash_tendered !== undefined && cash_tendered !== null && cash_tendered !== ''
    ? parseNonNegativeNumber(cash_tendered, 'cash_tendered', 0)
    : cashAmt;

  const client = await db.connect();

  try {
    await client.query('BEGIN');
    const saleRes = await client.query(
      'SELECT * FROM sales WHERE id = $1 FOR UPDATE',
      [saleId]
    );
    if (!saleRes.rows.length) {
      throw new AppError(404, 'SALE_NOT_FOUND', 'Sale not found.');
    }

    const sale = saleRes.rows[0];
    if (req.user.role !== 'admin') {
      const userBranchId = getUserBranchId(req.user);
      if (!userBranchId || Number(sale.branch_id) !== userBranchId) {
        throw new AppError(403, 'FORBIDDEN_BRANCH', 'You can only approve payments for your assigned branch.');
      }
      if (sale.created_by && sale.created_by === req.user.username) {
        throw new AppError(403, 'SELF_APPROVAL_FORBIDDEN', 'You cannot approve an order you created.');
      }
    }

    if (sale.payment_status !== 'pending_payment') {
      throw new AppError(409, 'SALE_ALREADY_PROCESSED', 'Sale has already been processed.');
    }

    const totalDue = parseFloat(sale.total || 0);
    const method = paymentMethod || sale.paymentmethod || 'cash';

    if (method !== 'credit') {
      if ((cashAmt + mpesaAmt + 0.01) < totalDue) {
        throw new AppError(
          400,
          'INSUFFICIENT_PAYMENT',
          `Paid amount (KES ${(cashAmt + mpesaAmt).toFixed(2)}) is less than Total Due (KES ${totalDue.toFixed(2)}).`
        );
      }
      if ((tendered + 0.01) < cashAmt) {
        throw new AppError(400, 'INSUFFICIENT_TENDER', 'Cash tendered cannot be less than cash amount applied.');
      }
    }

    const rawRef = (typeof payment_reference === 'string' && payment_reference.trim())
      ? payment_reference
      : sale.payment_reference;
    const cleanRef = rawRef ? String(rawRef).trim().toUpperCase() : null;

    if (mpesaAmt > 0 && !cleanRef) {
      throw new AppError(400, 'MPESA_REF_REQUIRED', 'M-PESA transaction code is required when M-Pesa amount > 0.');
    }

    if (cleanRef && !['N/A', 'CASH', 'NONE'].includes(cleanRef)) {
      const dup = await client.query(
        `SELECT id FROM sales
         WHERE UPPER(TRIM(payment_reference)) = $1
           AND id <> $2
           AND payment_status <> 'rejected'
           AND status <> 'cancelled'
         LIMIT 1`,
        [cleanRef, saleId]
      );
      if (dup.rows.length) {
        throw new AppError(409, 'DUPLICATE_PAYMENT_REFERENCE', `Transaction code "${cleanRef}" has already been used.`);
      }
    }

    const changeGiven = Math.max(0, Math.round((tendered - cashAmt) * 100) / 100);

    // Atomic guarded stock deduction
    const items = await client.query('SELECT * FROM sale_items WHERE saleid = $1', [saleId]);
    for (const item of items.rows) {
      const qty = parsePositiveNumber(item.quantity, 'item quantity');
      const stockUpdate = await client.query(
        `UPDATE branch_stock SET stock = stock - $1
         WHERE branch_id = $2 AND product_id = $3 AND stock >= $1`,
        [qty, sale.branch_id, item.productid]
      );
      if (stockUpdate.rowCount === 0) {
        throw new AppError(409, 'INSUFFICIENT_STOCK', `Insufficient stock for ${item.productname || item.productid}.`);
      }
    }

    const updatedRes = await client.query(
      `UPDATE sales
       SET payment_status = 'approved',
           paymentMethod = $1,
           cash_amount = $2,
           mpesa_amount = $3,
           cash_tendered = $4,
           change_given = $5,
           payment_reference = $6,
           confirmed_by = $7,
           confirmed_at = NOW()
       WHERE id = $8
       RETURNING *`,
      [method, cashAmt, mpesaAmt, tendered, changeGiven, cleanRef, req.user.username, saleId]
    );

    const custRes = sale.customer_id
      ? await client.query('SELECT name, kra_pin FROM customers WHERE id = $1', [sale.customer_id])
      : { rows: [] };

    await client.query('COMMIT');

    res.json({
      success: true,
      sale: {
        ...updatedRes.rows[0],
        customer_name: custRes.rows[0]?.name || 'walk-in customer',
        customer_kra_pin: custRes.rows[0]?.kra_pin || null,
        items: items.rows
      }
    });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505' && err.constraint === 'idx_unique_payment_reference') {
      throw new AppError(409, 'DUPLICATE_PAYMENT_REFERENCE', 'That transaction code has already been used.');
    }
    throw err;
  } finally {
    client.release();
  }
}));

// PUT /api/payments/:id/reject
router.put('/:id/reject', authMiddleware, requireRole('admin', 'cashier'), asyncHandler(async (req, res) => {
  const saleId = req.params.id;
  const client = await db.connect();

  try {
    await client.query('BEGIN');
    const saleRes = await client.query('SELECT id, branch_id, created_by, payment_status FROM sales WHERE id = $1 FOR UPDATE', [saleId]);
    if (!saleRes.rows.length) {
      throw new AppError(404, 'SALE_NOT_FOUND', 'Sale not found.');
    }

    const sale = saleRes.rows[0];
    if (req.user.role !== 'admin') {
      const userBranchId = getUserBranchId(req.user);
      if (!userBranchId || Number(sale.branch_id) !== userBranchId) {
        throw new AppError(403, 'FORBIDDEN_BRANCH', 'You can only reject orders for your assigned branch.');
      }
      if (sale.created_by && sale.created_by === req.user.username) {
        throw new AppError(403, 'SELF_APPROVAL_FORBIDDEN', 'You cannot reject an order you created.');
      }
    }

    if (sale.payment_status !== 'pending_payment') {
      throw new AppError(409, 'SALE_ALREADY_PROCESSED', 'Sale has already been processed.');
    }

    await client.query(
      `UPDATE sales SET payment_status = 'rejected', status = 'cancelled' WHERE id = $1 AND payment_status = 'pending_payment'`,
      [saleId]
    );
    await client.query('COMMIT');
    res.json({ success: true, message: 'Order cancelled' });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}));

module.exports = router;