const express = require('express');
const router = express.Router();
const { randomUUID } = require('crypto');
const db = require('../../../database');
const { authMiddleware, requireBranch, getUserBranchId } = require('../../../middleware/auth');
const { asyncHandler, AppError } = require('../../../middleware/errorHandler');
const { parsePositiveInt, parsePositiveNumber } = require('../../platform/validation');

router.get('/', authMiddleware, requireBranch, asyncHandler(async (req, res) => {
  const isAdmin = req.user.role === 'admin';
  const params = [];
  let whereClause = '';
  if (!isAdmin) {
    whereClause = 'WHERE t.from_branch_id = $1 OR t.to_branch_id = $1';
    params.push(req.userBranchId);
  }

  const result = await db.query(`
    SELECT t.*,
           b1.name AS from_branch_name,
           b2.name AS to_branch_name
    FROM transfers t
    LEFT JOIN branches b1 ON t.from_branch_id = b1.id
    LEFT JOIN branches b2 ON t.to_branch_id = b2.id
    ${whereClause}
    ORDER BY t.created_at DESC
  `, params);

  const transfers = result.rows;

  for (const t of transfers) {
    const itemsRes = await db.query(`
      SELECT ti.*, p.name AS product_name
      FROM transfer_items ti
      JOIN products p ON ti.product_id = p.id
      WHERE ti.transfer_id = $1
    `, [t.id]);
    t.items = itemsRes.rows;
  }

  res.json(transfers);
}));

router.post('/', authMiddleware, requireBranch, asyncHandler(async (req, res) => {
  const { from_branch_id, to_branch_id, notes, items } = req.body || {};

  if (!Array.isArray(items) || !items.length) {
    throw new AppError(400, 'EMPTY_TRANSFER', 'At least one transfer item is required.');
  }

  const toBranchId = parsePositiveInt(to_branch_id, 'to_branch_id');
  let fromBranchId;
  if (req.user.role === 'admin') {
    fromBranchId = parsePositiveInt(from_branch_id, 'from_branch_id');
  } else {
    if (from_branch_id !== undefined && from_branch_id !== null && from_branch_id !== '') {
      const requestedFrom = parsePositiveInt(from_branch_id, 'from_branch_id');
      if (requestedFrom !== req.userBranchId) {
        throw new AppError(403, 'FORBIDDEN_BRANCH', 'You can only transfer stock out of your assigned branch.');
      }
    }
    fromBranchId = req.userBranchId;
  }

  if (fromBranchId === toBranchId) {
    throw new AppError(400, 'SAME_BRANCH', 'Source and destination branches must be different.');
  }

  // Validate all items before opening a transaction
  const validatedItems = items.map(item => {
    if (!item || typeof item.product_id !== 'string' || !item.product_id.trim()) {
      throw new AppError(400, 'INVALID_PRODUCT', 'Each transfer item must include a valid product_id.');
    }
    return {
      product_id: item.product_id.trim(),
      quantity: parsePositiveNumber(item.quantity, 'quantity'),
      condition: (String(item.condition || 'open').toLowerCase() === 'closed') ? 'Closed' : 'Open'
    };
  });

  const transferId = randomUUID();
  const client = await db.connect();

  try {
    await client.query('BEGIN');

    await client.query(
      `INSERT INTO transfers (id, from_branch_id, to_branch_id, status, notes, created_by, created_at)
       VALUES ($1, $2, $3, 'pending', $4, $5, NOW())`,
      [transferId, fromBranchId, toBranchId, notes || null, req.user.username]
    );

    const enrichedItems = [];
    for (const item of validatedItems) {
      const prodRes = await client.query('SELECT name, barcode FROM products WHERE id = $1', [item.product_id]);
      if (!prodRes.rows.length) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', `Product ${item.product_id} not found.`);
      }

      // Atomic guarded stock deduction prevents negative balances and concurrent overdrafts
      const stockUpdate = await client.query(
        `UPDATE branch_stock SET stock = stock - $1
         WHERE branch_id = $2 AND product_id = $3 AND stock >= $1`,
        [item.quantity, fromBranchId, item.product_id]
      );
      if (stockUpdate.rowCount === 0) {
        throw new AppError(409, 'INSUFFICIENT_STOCK', `Insufficient stock for ${prodRes.rows[0].name || item.product_id}.`);
      }

      await client.query(
        `INSERT INTO transfer_items (transfer_id, product_id, quantity)
         VALUES ($1, $2, $3)`,
        [transferId, item.product_id, item.quantity]
      );

      enrichedItems.push({
        product_id: item.product_id,
        product_name: prodRes.rows[0].name || 'Item',
        barcode: prodRes.rows[0].barcode || '',
        quantity: item.quantity,
        condition: item.condition
      });
    }

    const bRes = await client.query('SELECT id, name FROM branches WHERE id = ANY($1)', [[fromBranchId, toBranchId]]);
    const bMap = Object.fromEntries(bRes.rows.map(b => [b.id, b.name]));

    await client.query('COMMIT');
    res.status(201).json({
      id: transferId,
      from_branch_id: fromBranchId,
      to_branch_id: toBranchId,
      from_branch_name: bMap[fromBranchId] || `Branch ${fromBranchId}`,
      to_branch_name: bMap[toBranchId] || `Branch ${toBranchId}`,
      status: 'pending',
      notes: notes || '',
      created_by: req.user.username,
      created_at: new Date().toISOString(),
      items: enrichedItems
    });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}));

router.put('/mark-seen', authMiddleware, asyncHandler(async (req, res) => {
  if (req.user.role !== 'admin') return res.json({ success: true });
  await db.query(
    `UPDATE transfers SET admin_seen = true
     WHERE status IN ('received', 'cancelled', 'issue_reported') AND admin_seen = false`
  );
  res.json({ success: true });
}));

router.put('/:id/receive', authMiddleware, asyncHandler(async (req, res) => {
  const transferId = req.params.id;
  const client = await db.connect();

  try {
    await client.query('BEGIN');

    const transferRes = await client.query('SELECT * FROM transfers WHERE id = $1 FOR UPDATE', [transferId]);
    if (!transferRes.rows.length) {
      throw new AppError(404, 'TRANSFER_NOT_FOUND', 'Transfer not found.');
    }

    const transfer = transferRes.rows[0];
    if (req.user.role !== 'admin') {
      const userBranchId = getUserBranchId(req.user);
      if (!userBranchId || userBranchId !== Number(transfer.to_branch_id)) {
        throw new AppError(403, 'FORBIDDEN_BRANCH', 'Only the receiving branch or an admin can receive this transfer.');
      }
    }

    if (transfer.status !== 'pending') {
      throw new AppError(409, 'TRANSFER_ALREADY_PROCESSED', 'Transfer has already been processed.');
    }

    const itemsRes = await client.query('SELECT * FROM transfer_items WHERE transfer_id = $1', [transferId]);

    for (const item of itemsRes.rows) {
      await client.query(
        `INSERT INTO branch_stock (branch_id, product_id, stock)
         VALUES ($1, $2, $3)
         ON CONFLICT (branch_id, product_id)
         DO UPDATE SET stock = branch_stock.stock + $3`,
        [transfer.to_branch_id, item.product_id, item.quantity]
      );
    }

    await client.query(
      `UPDATE transfers
       SET status = 'received', received_by = $1, received_at = NOW(), admin_seen = false
       WHERE id = $2`,
      [req.user.username, transferId]
    );

    await client.query('COMMIT');
    res.json({ success: true });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}));

router.put('/:id/report-issue', authMiddleware, asyncHandler(async (req, res) => {
  const transferId = req.params.id;
  const { issue_note } = req.body || {};
  const client = await db.connect();

  try {
    await client.query('BEGIN');
    const transferRes = await client.query('SELECT * FROM transfers WHERE id = $1 FOR UPDATE', [transferId]);
    if (!transferRes.rows.length) {
      throw new AppError(404, 'TRANSFER_NOT_FOUND', 'Transfer not found.');
    }

    const transfer = transferRes.rows[0];
    if (req.user.role !== 'admin') {
      const userBranchId = getUserBranchId(req.user);
      if (!userBranchId || (userBranchId !== Number(transfer.from_branch_id) && userBranchId !== Number(transfer.to_branch_id))) {
        throw new AppError(403, 'FORBIDDEN_BRANCH', 'You are not authorized to report an issue on this transfer.');
      }
    }

    if (transfer.status !== 'pending') {
      throw new AppError(409, 'TRANSFER_ALREADY_PROCESSED', 'Transfer has already been processed.');
    }

    const noteText = `[ISSUE REPORTED by ${req.user.username}]: ${issue_note || 'Missing or damaged items'}`;
    await client.query(
      `UPDATE transfers
       SET status = 'issue_reported',
           notes = CASE WHEN notes IS NULL OR notes = '' THEN $1 ELSE notes || ' | ' || $1 END,
           admin_seen = false
       WHERE id = $2`,
      [noteText, transferId]
    );

    await client.query('COMMIT');
    res.json({ success: true, message: 'Issue reported to sender.' });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}));

router.put('/:id/cancel', authMiddleware, asyncHandler(async (req, res) => {
  const transferId = req.params.id;
  const client = await db.connect();

  try {
    await client.query('BEGIN');

    const transferRes = await client.query('SELECT * FROM transfers WHERE id = $1 FOR UPDATE', [transferId]);
    if (!transferRes.rows.length) {
      throw new AppError(404, 'TRANSFER_NOT_FOUND', 'Transfer not found.');
    }

    const transfer = transferRes.rows[0];
    if (req.user.role !== 'admin') {
      const userBranchId = getUserBranchId(req.user);
      if (!userBranchId || (userBranchId !== Number(transfer.from_branch_id) && userBranchId !== Number(transfer.to_branch_id))) {
        throw new AppError(403, 'FORBIDDEN_BRANCH', 'You are not authorized to cancel this transfer.');
      }
    }

    if (transfer.status !== 'pending') {
      throw new AppError(409, 'TRANSFER_ALREADY_PROCESSED', 'Transfer has already been processed.');
    }

    const itemsRes = await client.query('SELECT * FROM transfer_items WHERE transfer_id = $1', [transferId]);

    for (const item of itemsRes.rows) {
      await client.query(
        `UPDATE branch_stock
         SET stock = stock + $1
         WHERE branch_id = $2 AND product_id = $3`,
        [item.quantity, transfer.from_branch_id, item.product_id]
      );
    }

    await client.query(`UPDATE transfers SET status = 'cancelled', admin_seen = false WHERE id = $1`, [transferId]);
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}));

module.exports = router;