const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../../../database.js');
const { config } = require('../../config');
const { getUserBranchId } = require('../../../middleware/auth');
const { asyncHandler, AppError } = require('../../../middleware/errorHandler');

const DEFAULT_PERMISSIONS = {
  admin: ['pos', 'pending-payments', 'reports', 'products', 'transfers', 'customers', 'sales', 'users', 'settings'],
  cashier: ['pending-payments', 'sales', 'customers'],
  staff: ['pos', 'transfers', 'customers', 'sales']
};

// POST /api/auth/login
router.post('/login', asyncHandler(async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || !username.trim() || typeof password !== 'string' || !password) {
    throw new AppError(400, 'INVALID_INPUT', 'Username and password required.');
  }

  const userRes = await db.query('SELECT id, username, password, role, name, branch_id, permissions FROM users WHERE LOWER(TRIM(username)) = LOWER(TRIM($1))', [username]);
  if (!userRes.rows.length) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
  }

  const u = userRes.rows[0];
  const valid = await bcrypt.compare(password, u.password);
  if (!valid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
  }

  const userBranchId = getUserBranchId(u);
  if (u.role !== 'admin' && !userBranchId) {
    throw new AppError(403, 'BRANCH_REQUIRED', 'Account has no assigned branch. Contact an administrator.');
  }

  const defaultPerms = DEFAULT_PERMISSIONS[u.role] || DEFAULT_PERMISSIONS.staff;
  const permissions = u.role === 'admin'
    ? DEFAULT_PERMISSIONS.admin
    : (Array.isArray(u.permissions) ? u.permissions : defaultPerms);

  const token = jwt.sign(
    { id: u.id, username: u.username, role: u.role, branch_id: userBranchId, permissions },
    config.jwtSecret,
    { expiresIn: '24h' }
  );

  res.json({
    token,
    role: u.role,
    username: u.username,
    name: u.name,
    id: u.id,
    branch_id: userBranchId,
    permissions
  });
}));

module.exports = router;