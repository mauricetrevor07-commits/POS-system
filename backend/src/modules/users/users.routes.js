const express = require('express');
const router = express.Router();
const db = require('../../../database.js');
const bcrypt = require('bcryptjs');
const { randomUUID } = require('crypto');
const { authMiddleware, adminOnly } = require('../../../middleware/auth');
const { asyncHandler } = require('../../../middleware/errorHandler');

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
  const { id, name, username, password, role, branch_id, permissions } = req.body;
  const finalPermissions = role === 'admin'
    ? ALL_PERMISSIONS
    : (Array.isArray(permissions) ? permissions.filter(p => ALL_PERMISSIONS.includes(p)) : []);

  if (id) {
    let query = 'UPDATE users SET name = $1, username = $2, role = $3, branch_id = $4, permissions = $5::jsonb';
    const params = [name, username, role, branch_id || null, JSON.stringify(finalPermissions)];

    if (password) {
      const hash = await bcrypt.hash(password, 10);
      query += ', password = $6 WHERE id = $7';
      params.push(hash, id);
    } else {
      query += ' WHERE id = $6';
      params.push(id);
    }
    await db.query(query, params);
  } else {
    const hash = await bcrypt.hash(password, 10);
    const userId = randomUUID();
    await db.query(
      'INSERT INTO users (id, name, username, password, role, branch_id, permissions) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)',
      [userId, name, username, hash, role, branch_id || null, JSON.stringify(finalPermissions)]
    );
  }
  res.json({ success: true });
}));

// DELETE user
router.delete('/:id', authMiddleware, adminOnly, asyncHandler(async (req, res) => {
  await db.query('DELETE FROM users WHERE id = $1', [req.params.id]);
  res.json({ success: true });
}));

module.exports = router;