const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../../../database.js');

const JWT_SECRET = process.env.JWT_SECRET;

// POST /api/login
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password required' });
    }

    const user = await db.query('SELECT * FROM users WHERE LOWER(TRIM(username)) = LOWER(TRIM($1))', [username]);
    if (!user.rows.length) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const valid = bcrypt.compareSync(password, user.rows[0].password);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    const u = user.rows[0];
    const userBranchId = u.branch_id || (u.role === 'admin' ? null : 1);
    const defaultStaffPerms = ['pos', 'pending-payments', 'transfers', 'customers', 'sales'];
    const permissions = u.role === 'admin'
      ? ['pos', 'pending-payments', 'reports', 'products', 'transfers', 'customers', 'sales', 'users', 'settings']
      : (Array.isArray(u.permissions) ? u.permissions : defaultStaffPerms);

    const token = jwt.sign(
      { id: u.id, username: u.username, role: u.role, branch_id: userBranchId, permissions },
      JWT_SECRET,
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
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error during login' });
  }
});

module.exports = router; // 👈 THIS MUST BE THE LAST LINE