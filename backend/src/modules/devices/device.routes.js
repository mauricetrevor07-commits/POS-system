const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const db = require('../../../database.js');
const { config } = require('../../config');
const {
  authMiddleware,
  adminOnly,
  deviceGate,
  hashDeviceToken,
  DEVICE_COOKIE_NAME
} = require('../../../middleware/auth');
const { asyncHandler, AppError } = require('../../../middleware/errorHandler');

const enrollLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: { error: 'Too many enrollment attempts. Please wait 15 minutes.' }
});

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// 1. Enroll this browser with a one-time code (NO authMiddleware - this is the gate)
router.post('/enroll', enrollLimiter, asyncHandler(async (req, res) => {
  const code = (typeof req.body?.code === 'string' ? req.body.code : '').trim().toUpperCase();
  if (!code) {
    throw new AppError(400, 'INVALID_INPUT', 'Enrollment code is required.');
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashDeviceToken(rawToken);
  const client = await db.connect();

  let record;
  try {
    await client.query('BEGIN');
    // Atomically claim the single-use enrollment code in the same transaction as device creation
    const claimRes = await client.query(
      `UPDATE device_enrollment_codes
       SET used_at = NOW()
       WHERE code = $1 AND used_at IS NULL AND expires_at > NOW()
       RETURNING id, branch_id, device_label`,
      [code]
    );
    if (!claimRes.rows.length) {
      throw new AppError(400, 'INVALID_ENROLLMENT_CODE', 'Invalid or expired enrollment code.');
    }

    record = claimRes.rows[0];
    await client.query(
      `INSERT INTO authorized_devices (device_label, branch_id, token_hash)
       VALUES ($1, $2, $3)`,
      [record.device_label, record.branch_id, tokenHash]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  res.cookie(DEVICE_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'strict',
    path: '/',
    maxAge: 365 * 24 * 60 * 60 * 1000 // 1 year
  });

  res.json({ success: true, device_label: record.device_label });
}));

// 2. List all devices (Admin in Settings)
router.get('/', deviceGate, authMiddleware, adminOnly, asyncHandler(async (req, res) => {
  const result = await db.query(
    `SELECT d.id, d.device_label, d.branch_id, b.name AS branch_name,
            d.is_active, d.last_seen_at, d.enrolled_at, d.revoked_at, d.expires_at
     FROM authorized_devices d
     LEFT JOIN branches b ON b.id = d.branch_id
     ORDER BY d.is_active DESC, d.enrolled_at DESC`
  );

  const devices = result.rows.map(d => ({
    ...d,
    is_current: d.id === req.device.id
  }));

  res.json({ devices });
}));

// 3. Generate a 1-time enrollment code (Admin in Settings, requires password)
router.post('/codes', deviceGate, authMiddleware, adminOnly, asyncHandler(async (req, res) => {
  const { branch_id, device_label, admin_password } = req.body || {};
  if (!device_label || typeof device_label !== 'string' || !device_label.trim() || !admin_password) {
    throw new AppError(400, 'INVALID_INPUT', 'Terminal name and admin password are required.');
  }

  const userRes = await db.query('SELECT password FROM users WHERE id = $1', [req.user.id]);
  if (!userRes.rows.length || !(await bcrypt.compare(admin_password, userRes.rows[0].password))) {
    throw new AppError(403, 'INVALID_PASSWORD', 'Incorrect admin password.');
  }

  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  const code = `POS-${randomPart}`;

  const insertRes = await db.query(
    `INSERT INTO device_enrollment_codes (code, branch_id, device_label, created_by, expires_at)
     VALUES ($1, $2, $3, $4, NOW() + INTERVAL '15 minutes')
     RETURNING code, expires_at`,
    [code, branch_id || null, device_label.trim(), req.user.id]
  );

  res.json(insertRes.rows[0]);
}));

// 4. Revoke a device (Admin in Settings, requires password)
router.patch('/:id/revoke', deviceGate, authMiddleware, adminOnly, asyncHandler(async (req, res) => {
  const targetId = parseInt(req.params.id, 10);
  const { admin_password } = req.body || {};

  if (!admin_password) {
    throw new AppError(400, 'INVALID_INPUT', 'Admin password is required to revoke a terminal.');
  }
  if (!Number.isInteger(targetId) || targetId <= 0) {
    throw new AppError(400, 'INVALID_INPUT', 'Invalid device ID.');
  }
  if (targetId === req.device.id) {
    throw new AppError(400, 'CANNOT_REVOKE_CURRENT', 'You cannot revoke the terminal you are currently using.');
  }

  const userRes = await db.query('SELECT password FROM users WHERE id = $1', [req.user.id]);
  if (!userRes.rows.length || !(await bcrypt.compare(admin_password, userRes.rows[0].password))) {
    throw new AppError(403, 'INVALID_PASSWORD', 'Incorrect admin password.');
  }

  await db.query(
    `UPDATE authorized_devices
     SET is_active = false, revoked_at = NOW()
     WHERE id = $1`,
    [targetId]
  );

  res.json({ success: true });
}));

// 5. Admin override (constant-time master key check, generic error message, server-side expiry for temporary sessions)
router.post('/admin-override', enrollLimiter, asyncHandler(async (req, res) => {
  const { username, password, master_key, temporary } = req.body || {};
  const expectedKey = config.adminMasterKey;

  if (!expectedKey) {
    throw new AppError(503, 'OVERRIDE_NOT_CONFIGURED', 'Admin master override is not configured on the server.');
  }
  if (typeof username !== 'string' || !username.trim() || typeof password !== 'string' || !password || typeof master_key !== 'string' || !master_key) {
    throw new AppError(400, 'INVALID_INPUT', 'Username, password and master key are required.');
  }

  const keyMatches = safeEqual(master_key, expectedKey);
  const userRes = await db.query(
    `SELECT id, password, role FROM users WHERE LOWER(TRIM(username)) = LOWER(TRIM($1))`,
    [username]
  );
  const user = userRes.rows[0];
  const passwordValid = user ? await bcrypt.compare(password, user.password) : false;

  if (!keyMatches || !user || user.role !== 'admin' || !passwordValid) {
    throw new AppError(403, 'OVERRIDE_DENIED', 'Invalid admin credentials or master key.');
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashDeviceToken(rawToken);
  const isTemp = Boolean(temporary);
  const label = isTemp ? `Admin Temp (${username.trim()})` : `Admin Mobile/Remote (${username.trim()})`;
  const expiresExpr = isTemp ? "NOW() + INTERVAL '4 hours'" : 'NULL';

  await db.query(
    `INSERT INTO authorized_devices (device_label, branch_id, token_hash, expires_at)
     VALUES ($1, NULL, $2, ${expiresExpr})`,
    [label, tokenHash]
  );

  res.cookie(DEVICE_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'strict',
    path: '/',
    maxAge: isTemp ? 4 * 60 * 60 * 1000 : 365 * 24 * 60 * 60 * 1000
  });

  res.json({ success: true });
}));

module.exports = router;