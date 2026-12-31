const express = require('express');
const router = express.Router();
const db = require('../../../database.js');
const bcrypt = require('bcryptjs');
const { randomUUID } = require('crypto');
const { authMiddleware, adminOnly } = require('../../../middleware/auth');
const { asyncHandler, AppError } = require('../../../middleware/errorHandler');
const { parsePositiveInt } = require('../../platform/validation');

const ALLOWED_ROLES = ['admin', 'cashier', 'staff'];
const ALL_PERMISSIONS = [
  'pos', 'pending-payments', 'reports', 'products',
  'transfers', 'customers', 'sales', 'users', 'settings'
];

// GET all users
router.get('/', authMiddleware, adminOnly, asyncHandler(async (req, res) => {
  const result = await db.query(
    'SELECT id, name, username, role, branch_id, permissions, created_at FROM users ORDER BY created_at DESC'
  );
  res.json(result.rows);
}));

// POST create or update user
router.post('/', authMiddleware, adminOnly, asyncHandler(async (req, res) => {
  const { id, name, username, password, role, branch_id, permissions } = req.body || {};

  if (!ALLOWED_ROLES.includes(role)) {
    throw new AppError(400, 'INVALID_ROLE', `Role must be one of: ${ALLOWED_ROLES.join(', ')}.`);
  }
  if (typeof username !== 'string' || !username.trim()) {
    throw new AppError(400, 'INVALID_INPUT', 'Username is required.');
  }

  let parsedBranchId = null;
  if (role !== 'admin') {
    parsedBranchId = parsePositiveInt(branch_id, 'branch_id');
  } else if (branch_id !== undefined && branch_id !== null && branch_id !== '') {
    parsedBranchId = parsePositiveInt(branch_id, 'branch_id');
  }

  const finalPermissions = role === 'admin'
    ? ALL_PERMISSIONS
    : (Array.isArray(permissions) ? permissions.filter(p => ALL_PERMISSIONS.includes(p)) : []);

  if (id) {
    const existingRes = await db.query('SELECT id, role FROM users WHERE id = $1', [id]);
    if (!existingRes.rows.length) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
    }
    if (existingRes.rows[0].role === 'admin' && role !== 'admin') {
      const adminCount = await db.query(`SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin'`);
      if (adminCount.rows[0].count <= 1) {
        throw new AppError(409, 'LAST_ADMIN', 'Cannot demote the last remaining administrator.');
      }
    }

    let query = 'UPDATE users SET name = $1, username = $2, role = $3, branch_id = $4, permissions = $5::jsonb';
    const params = [name || null, username.trim(), role, parsedBranchId, JSON.stringify(finalPermissions)];

    if (password !== undefined && password !== null && password !== '') {
      if (typeof password !== 'string' || password.length < 8) {
        throw new AppError(400, 'WEAK_PASSWORD', 'Password must be at least 8 characters.');
      }
      const hash = await bcrypt.hash(password, 10);
      query += ', password = $6 WHERE id = $7';
      params.push(hash, id);
    } else {
      query += ' WHERE id = $6';
      params.push(id);
    }
    await db.query(query, params);
  } else {
    if (typeof password !== 'string' || password.length < 8) {
      throw new AppError(400, 'WEAK_PASSWORD', 'Password must be at least 8 characters.');
    }
    const hash = await bcrypt.hash(password, 10);
    const userId = randomUUID();
    await db.query(
      'INSERT INTO users (id, name, username, password, role, branch_id, permissions) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)',
      [userId, name || null, username.trim(), hash, role, parsedBranchId, JSON.stringify(finalPermissions)]
    );
  }
  res.json({ success: true });
}));

// DELETE user
router.delete('/:id', authMiddleware, adminOnly, asyncHandler(async (req, res) => {
  if (req.params.id === req.user.id) {
    throw new AppError(400, 'SELF_DELETE_FORBIDDEN', 'You cannot delete your own account.');
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const targetRes = await client.query('SELECT id, role FROM users WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!targetRes.rows.length) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
    }
    if (targetRes.rows[0].role === 'admin') {
      const adminCount = await client.query(`SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin'`);
      if (adminCount.rows[0].count <= 1) {
        throw new AppError(409, 'LAST_ADMIN', 'Cannot delete the last remaining administrator.');
      }
    }
    await client.query('DELETE FROM users WHERE id = $1', [req.params.id]);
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