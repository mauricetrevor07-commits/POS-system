const express = require('express');
const router = express.Router();
const { randomUUID } = require('crypto');
const db = require('../database.js');
const { authMiddleware } = require('../middleware/auth');

// POST /api/sales (Secure Checkout)
router.post('/', authMiddleware, async (req, res) => {
  const saleBranchId = req.user.role === 'staff' ? (req.user.branch_id || 1) : (parseInt(branch_id) || req.user.branch_id || 1);
  const finalCustomerId = (customer_id && customer_id.trim() !== '') ? customer_id : null;
  const finalVatRate = vat_rate !== undefined && vat_rate !== null ? parseFloat(vat_rate) : 0.16;
  const paymentStatus = 'pending_payment';

  if (!items || !items.length) return res.status(400).json({ error: 'Cart is empty' });
  if (!idempotency_key) return res.status(400).json({ error: 'Security Error: Idempotency key missing' });
 
  const client = await db.connect(); 
  
  try {
    await client.query('BEGIN'); // START TRANSACTION

    // 1. Idempotency Check
    const checkExisting = await client.query('SELECT id FROM sales WHERE idempotency_key = $1', [idempotency_key]);
    if (checkExisting.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(200).json({ success: true, message: 'Sale already processed', saleId: checkExisting.rows[0].id });
    }

    const saleBranchId = req.user.role === 'staff' ? (req.user.branch_id || 1) : (parseInt(branch_id) || req.user.branch_id || 1);
    const finalCustomerId = (customer_id && customer_id.trim() !== '') ? customer_id : null;
    const finalVatRate = vat_rate !== undefined && vat_rate !== null ? parseFloat(vat_rate) : 0.16;
    const isCash = paymentMethod === 'cash';
    const paymentStatus = isCash ? 'approved' : 'pending_payment';

    let subtotal = 0;
    const evaluatedItems = [];

    // dupilcate transaction code check
    const cleanRef = payment_reference ? payment_reference.trim().toUpperCase() : null;
    if (cleanRef && !['N/A', 'CASH', 'NONE'].includes(cleanRef)) {
      const dupRef = await client.query(
        `SELECT id FROM sales
        WHERE UPPER(TRIM(payment_reference)) = $1
          AND payment_status <> 'rejected'
          AND status <> 'cancelled'
        LIMIT 1`
        [cleanRef]
      );
      if (dupRef.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: `Transaction code "${cleanRef} has already been used on Sale #${dupRef.rows[0].id.slice(0, 8).toupperCase()}.`
        });
      }
    }

    // 2. Loop Items, Lock Rows, Calculate Prices
    for (const item of items) {
      // Step A: Fetch and Lock the Product (No aliases to avoid errors)
      const prodResult = await client.query(
        `SELECT id, name, price FROM products WHERE id = $1 FOR UPDATE`, 
        [item.productId]
      );
      
      if (!prodResult.rows.length) throw new Error(`Product not found`);
      const product = prodResult.rows[0];

      // Step B: Fetch and Lock the Branch Stock
      let stockResult = await client.query(
        `SELECT stock FROM branch_stock WHERE product_id = $1 AND branch_id = $2 FOR UPDATE`, 
        [item.productId, saleBranchId]
      );
      
      let currentStock = 0;
      if (stockResult.rows.length > 0) {
        currentStock = parseFloat(stockResult.rows[0].stock);
      } else {
        // Create a 0 stock record if it doesn't exist for this branch
        await client.query(
          `INSERT INTO branch_stock (branch_id, product_id, stock) VALUES ($1, $2, 0) ON CONFLICT DO NOTHING`,
          [saleBranchId, item.productId]
        );
      }

      if (currentStock < item.quantity) {
        throw new Error(`Insufficient stock for ${product.name}. Available: ${currentStock}, Requested: ${item.quantity}`);
      }

      const price = parseFloat(product.price); 
      subtotal += price * item.quantity;
      
      evaluatedItems.push({ 
        productId: item.productId, 
        productName: product.name, 
        quantity: item.quantity, 
        price 
      });
    }

    // 3. Calculate Final Totals
    const vatAmount = finalVatRate > 0 ? Math.round(subtotal * finalVatRate * 100) / 100 : 0;
    const total = Math.round((subtotal + vatAmount) * 100) / 100;
    const saleId = randomUUID();

    // 4. Insert Sale
    const cashAmt = parseFloat(req.body.cash_amount) || 0;
    const mpesaAmt = parseFloat(req.body.mpesa_amount) || 0;

    await client.query(
      `INSERT INTO sales (id, idempotency_key, branch_id, customer_id, subtotal, vat_rate, vat_amount, total, paymentMethod, payment_reference, cash_amount, mpesa_amount, credit_terms, due_date, payment_status, status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'completed',$16)`,
      [saleId, idempotency_key, saleBranchId, finalCustomerId, subtotal, finalVatRate, vatAmount, total, paymentMethod || 'cash', cleanRef, cashAmt, mpesaAmt, credit_terms || null, due_date || null, paymentStatus, req.user.username]
    );
    

    // 5. Insert Sale Items & Deduct Stock (Only if Cash)
    for (const item of evaluatedItems) {
      // FIXED: Column names are lowercase, no quotes.
      await client.query(
        `INSERT INTO sale_items (saleid, productid, productname, quantity, price) 
         VALUES ($1,$2,$3,$4,$5)`,
        [saleId, item.productId, item.productName, item.quantity, item.price]
      );
      
    }

    let customerName = 'walk-in Customer';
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
      paymentMethod: paymentMethod || 'cash',
      payment_reference: cleanRef,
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
    if (err.code === '23505' && err.constraint === 'idx_unique_payment_reference') {
      res.status(409).json({ error: `Transaction code "${cleanRef}" has already been used.` });
    } else {
      res.status(500).json({ error: err.message });
    }
  } finally {
    client.release();
  }
});

// GET /api/sales (Sales History)
router.get('/', authMiddleware, async (req, res) => {
  try {
    const isAdmin = req.user.role === 'admin';
    const userBranch = req.user.branch_id || 1;

    let sql = `
      SELECT s.*, c.name AS customer_name, c.kra_pin AS customer_kra_pin
      FROM sales s 
      LEFT JOIN customers c ON s.customer_id = c.id
    `;
    const params = [];
    
    if (!isAdmin) {
      sql += ` WHERE s.branch_id = $1`;
      params.push(userBranch);
    }
    
    sql += " ORDER BY s.timestamp DESC";
    
    const sales = await db.query(sql, params);
    
    for (let sale of sales.rows) {
      // FIXED: use lowercase saleid
      const items = await db.query('SELECT * FROM sale_items WHERE saleid = $1', [sale.id]);
      sale.items = items.rows;
    }
    
    res.json(sales.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;