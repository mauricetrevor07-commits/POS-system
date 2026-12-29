const express = require('express');
const router = express.Router();
const { randomUUID } = require ('crypto');
const db = require('../../../database');
const jwt = require('jsonwebtoken');
const JWT_SECRET = process.env.JWT_SECRET;

const auth = (req, res, next) => {
    try{
        const token = req.headers['x-auth-token'] || req.headers['authorization']?.split(' ')[1];
        if (!token) return res.status(401).json({ error: 'Unauthorised'});
        req.user = jwt.verify(token, JWT_SECRET);
        next();
    } catch (err) {
        res.status(401).json({ error: 'Invalid token' });
    }
};

router.get('/', auth, async (req, res) => {
    try {
    const result = await db.query(`
        SELECT t.*,
            b1.name AS from_branch_name,
            b2.name AS to_branch_name
            FROM transfers t
            LEFT JOIN branches b1 ON t.from_branch_id = b1.id
            LEFT JOIN branches b2 ON t.to_branch_id = b2.id
            ORDER BY t.created_at DESC
            `);

            const transfers = result.rows;

            for (let t of transfers) {
                const itemsRes = await db.query(`
                    SELECT ti.*, p.name AS product_name
                    FROM transfer_items ti
                    JOIN products p ON ti.product_id = p.id
                    WHERE ti.transfer_id = $1
                    `, [t.id]);
                    t.items = itemsRes.rows;
            }

            res.json(transfers);
        } catch (err) {
            console.error("GET Transfers Error:", err);
            res.status(500).json({ error: err.message });
        }
});

router.post('/', auth, async (req, res) => {
  const { from_branch_id, to_branch_id, notes, items } = req.body;
  const transferId = randomUUID();
  const client = await db.connect();

  try {
    await client.query('BEGIN');

    await client.query(
      `INSERT INTO transfers (id, from_branch_id, to_branch_id, status, notes, created_by, created_at)
       VALUES ($1, $2, $3, 'pending', $4, $5, NOW())`,
      [transferId, from_branch_id, to_branch_id, notes || null, req.user.username]
    );

    const enrichedItems = [];
    for (const item of items) {
      const condition = (item.condition || 'open').toLowerCase() === 'closed' ? 'Closed' : 'Open';

      await client.query(
        `INSERT INTO transfer_items (transfer_id, product_id, quantity)
         VALUES ($1, $2, $3)`,
        [transferId, item.product_id, item.quantity]
      );

      const prodRes = await client.query('SELECT name, barcode FROM products WHERE id = $1', [item.product_id]);
      const stockCheck = await client.query(
        `SELECT stock FROM branch_stock WHERE branch_id = $1 AND product_id = $2 FOR UPDATE`,
        [from_branch_id, item.product_id]
      );

      if (!stockCheck.rows.length || parseFloat(stockCheck.rows[0].stock) < parseFloat(item.quantity)) {
        throw new Error(`Insufficient stock for ${prodRes.rows[0]?.name || item.product_id}`);
      }

      await client.query(
        `UPDATE branch_stock SET stock = stock - $1 WHERE branch_id = $2 AND product_id = $3`,
        [item.quantity, from_branch_id, item.product_id]
      );

      enrichedItems.push({
        product_id: item.product_id,
        product_name: prodRes.rows[0]?.name || 'Item',
        barcode: prodRes.rows[0]?.barcode || '',
        quantity: parseFloat(item.quantity),
        condition
      });
    }

    const bRes = await client.query('SELECT id, name FROM branches WHERE id = ANY($1)', [[from_branch_id, to_branch_id]]);
    const bMap = Object.fromEntries(bRes.rows.map(b => [b.id, b.name]));

    await client.query('COMMIT');
    res.status(201).json({
      id: transferId,
      from_branch_id,
      to_branch_id,
      from_branch_name: bMap[from_branch_id] || `Branch ${from_branch_id}`,
      to_branch_name: bMap[to_branch_id] || `Branch ${to_branch_id}`,
      status: 'pending',
      notes: notes || '',
      created_by: req.user.username,
      created_at: new Date().toISOString(),
      items: enrichedItems
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('POST Transfer Error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

router.put('/:id/receive', auth, async (req, res) => {
    const transferId = req.params.id;
    const client = await db.connect();

    try {
        await client.query('BEGIN');

        const transferRes = await client.query('SELECT * FROM transfers WHERE id = $1 AND status = $2 FOR UPDATE', [transferId,'pending']);
        if (!transferRes.rows.length) throw new Error('Transfer not found or already processed');
        const transfer = transferRes.rows[0];
        const itemsRes = await client.query('SELECT * FROM transfer_items WHERE transfer_id = $1', [transferId]);

        for (let item of itemsRes.rows) {
            await client.query(`
                INSERT INTO branch_stock (branch_id, product_id, stock)
                VALUES ($1, $2, $3)
                ON CONFLICT (branch_id, product_id)
                DO UPDATE SET stock = branch_stock.stock + $3
                `, [transfer.to_branch_id, item.product_id, item.quantity]);
        }

        await client.query(`
            UPDATE transfers
            SET status = 'received', received_by = $1, received_at = NOw(), admin_seen = false
            WHERE id = $2
            `, [req.user.username, transferId]);

            await client.query('COMMIT');
            res.json({ success:true});
        } catch (err) {
            await client.query('ROLLBACK');
            res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

router.put('/:id/report-issue', auth, async (req, res) => {
  const transferId = req.params.id;
  const { issue_note } = req.body || {};

  try {
    const noteText = `[ISSUE REPORTED by ${req.user.username}]: ${issue_note || 'Missing or damaged items'}`;
    await db.query(
      `UPDATE transfers
       SET status = 'issue_reported',
           notes = CASE WHEN notes IS NULL OR notes = '' THEN $1 ELSE notes || ' | ' || $1 END,
           admin_seen = false
       WHERE id = $2 AND status = 'pending'`,
      [noteText, transferId]
    );
    res.json({ success: true, message: 'Issue reported to sender.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/:id/cancel', auth, async (req, res) => {
    const transferId = req.params.id;
    const client = await db.connect();

    try {
        await client.query('BEGIN');

        const transferRes = await client.query('SELECT * FROM transfers WHERE id = $1 AND status = $2 FOR UPDATE', [transferId, 'pending']);
        if (!transferRes.rows.length) throw new Error('Transfer not found or already processed');

        const transfer = transferRes.rows[0];
        if (
            req.user.role !== 'admin' &&
            req.user.branch_id !== transfer.from_branch_id &&
            req.user.branch_id !== transfer.to_branch_id
        ) {
            throw new Error('You are not authorized to cancel this transfer');
        }
        const itemsRes = await client.query('SELECT * FROM transfer_items WHERE transfer_id = $1', [transferId]);

        for (let item of itemsRes.rows) {
            await client.query(`
                UPDATE branch_stock
                SET stock = stock + $1
                WHERE branch_id = $2 AND product_id = $3
                `, [item.quantity, transfer.from_branch_id, item.product_id]);
        }

        await client.query(`UPDATE transfers SET status = 'cancelled', admin_seen = false WHERE id = $1`, [transferId]);
        await client.query('COMMIT');
        res.json({ success: true});
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

router.put('/mark-seen', auth, async (req, res) => {
    if (req.user.role !== 'admin') return res.join({ success: true });
    await db.query(`UPDATE transfers SET admin_seen = true
         WHERE status IN ('received', 'cancelled', 'issue_reported') AND admin_seen = false`);
    res.json({ success: true });
});

module.exports = router;