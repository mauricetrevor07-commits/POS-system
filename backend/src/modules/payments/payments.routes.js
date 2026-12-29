const express = require('express');
const router = express.Router();
const db = require('../../../database.js');
const jwt = require('jsonwebtoken');
const { authMiddleware, adminOnly } = require('../../../middleware/auth');

const JWT_SECRET = process.env.JWT_SECRET || 'autopak-super-secret-key-2026';

const requireAdmin = (req, res, next) => {
  try {
    const token = req.headers['x-auth-token'] || req.headers['authorization']?.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Unauthorized' });
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    req.user = decoded;
    next();
  } catch (err) {
    res.status(401).json({ error: 'Invalid token' });
  }
};

// GET /api/payments/pending
router.get('/pending', authMiddleware, async (req, res) => {
  try {
    const isAdmin = req.user.role === 'admin';
    const userBranch = req.user.branch_id || 1;
    const params = [];
    let whereClause = `WHERE s.payment_status = 'pending_payment'`;
    if (!isAdmin) {
      whereClause += `AND s.branch_id = $1`;
      params.push(userBranch);
    }

    const result = await db.query(`
      SELECT s.*, c.name AS customer_name, c.kra_pin AS customer_kra_pin, b.name AS branch_name
      FROM sales s
      LEFT JOIN customers c ON s.customer_id = c.id
      LEFT JOIN branches b ON s.branch_id = b.id
      ${whereClause}
      ORDER BY s.timestamp DESC
    `, params);

    for (let sale of result.rows) {
      // FIXED: changed "saleId" to saleid
      const items = await db.query('SELECT * FROM sale_items WHERE saleid = $1', [sale.id]);
      sale.items = items.rows;
    }
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

//credit alerts
router.get('/credit-alerts', authMiddleware, adminOnly, async (req, res) => {
  try {
    const result = await db.query(`
      SELECT s.*, c.name AS customer_name, c.phone AS customer_phone
      FROM sales s
      LEFT JOIN customers c ON s.customer_id = c.id
      WHERE s.paymentMethod = 'credit' AND s.payment_status != 'rejected' AND s.status != 'settled'
      ORDER BY s.due_date ASC
      `);
      res.json({ all: result.rows, overdue_count: 0, due_today_count: 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/payments/credit-alerts (ADDED MISSING ROUTE)
router.post('/mpesa-stk-demo', authMiddleware, async (req,res) => {
  const { phone, amount, order_ref } = req.body;
  if (!phone || !amount || parseFloat(amount) <= 0) {
    return res.status(400).json({error: 'Customer phone number and MPESA amount are required. '});
  }

  //stk push demo
  const mockCheckoutId = 'ws_CO_' + Date.now();
  const mockReceipt = 'S' + Math.random().toString(36).substring(2, 10).toUpperCase();

  res.json({
    success: true,
    mode: 'MPESA DEMO',
    MerchantRequestID: '29115-34620562-1',
    CheckoutRequestID: mockCheckoutId,
    ResponseCode: '0',
    ResponseDescription: 'Success. Request accepted for processing',
    CustomerMessage: `STK prompt for KES ${parseFloat(amount).toFixed(2)} sent to ${phone}.`,
    simulated_receipt: mockReceipt
  });
});

// PUT /api/payments/:id/approve
router.put('/:id/approve', authMiddleware, async (req, res) => {
  const saleId = req.params.id;
  const {
    paymentMethod,
    cash_amount = 0,
    mpesa_amount = 0,
    cash_tendered = 0,
    payment_reference = null
  } = req.body || {};

  const client = await db.connect();

  try {
    await client.query('BEGIN');
    const saleRes = await client.query(
      'SELECT * FROM sales WHERE id = $1 AND payment_status = $2 FOR UPDATE',
       [saleId, 'pending_payment']
      );
    if (!saleRes.rows.length) throw new Error('Sale not found or already confirmed');
    
    const sale = saleRes.rows[0];
    const totalDue = parseFloat(sale.total || 0);
    const cashAmt = parseFloat(cash_amount) || 0;
    const mpesaAmt = parseFloat(mpesa_amount) || 0;
    const tendered = parseFloat(cash_tendered) || cashAmt;
    const method = paymentMethod || sale.paymentmethod || 'cash';

    // full payment validation
    if (method !== 'credit' && (cashAmt + mpesaAmt + 0.01) < totalDue) {
      throw new Error (`paid amount (KES ${(cashAmt + mpesaAmt).toFixed(2)}) is less than Total Due (KES ${totalDue.toFixed(2)})`);
    }
    if (mpesaAmt > 0 && (!payment_reference || !payment_reference.trim())) {
      throw new Error('M-PESA transaction code is required when M-Pesa amount > 0');
    }

    const rawRef = payment_reference || sale.payment_reference || (mpesaAmt > 0 ? `MPESA -${Date.now().toString(36).toUpperCase()}` : null);
    const cleanRef = rawRef ? rawRef.trim().toUpperCase() : null;
    if (cleanRef && !['N/A', 'CASH', 'NONE'].includes(cleanRef)) {
      const dup = await client.query(
        `SELECT id FROM sales WHERE UPPER(TRIM(payment_reference)) = $1 AND id <> $2 AND payment_status <> 'rejected' AND status <> 'cancelled' LIMIT 1`,
        [cleanRef, saleId]
      );
      if (dup.rows.length) throw new Error(`Transaction code "${cleanRef}" has already been used.`);
    }

    const changeGiven = Math.max(0, Math.round((tendered - cashAmt) * 100) / 100);

    //stock deduction
    const items = await client.query('SELECT * FROM sale_items WHERE saleid = $1', [saleId]);
    
    for (const item of items.rows) {
        const stockRes = await client.query(
          `SELECT stock FROM branch_stock WHERE branch_id = $1 AND product_id = $2 FOR UPDATE`,
          [sale.branch_id, item.productid]
        );
        const avail = stockRes.rows.length ? parseFloat(stockRes.rows[0].stock) :0;
        if (avail < parseFloat(item.quantity)) {
          throw new Error(`Insufficient stock for ${item.productname} (available: ${avail})`);
        }
      await client.query(
        `UPDATE branch_stock SET stock = stock - $1 WHERE branch_id = $2 AND product_id = $3`,
        [item.quantity, sale.branch_id, item.productid]
      );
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
      : {rows: [] };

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
        res.status(400).json({ error: err.message });
      } finally {
        client.release();
      }
    });

// PUT /api/payments/:id/reject
router.put('/:id/reject', authMiddleware, async (req, res) => {
  try {
    await db.query(
      `UPDATE sales SET payment_status = 'rejected', status = 'cancelled' WHERE id = $1 AND payment_status = 'pending_payment'`,
       [req.params.id]
      );
    res.json({ success: true, message: 'Order cancelled' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;