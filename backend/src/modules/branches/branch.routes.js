const express = require('express');
const router = express.Router();
const db = require('../../../database.js');
const { config } = require('../../config');
const { authMiddleware, requireBranch, getUserBranchId } = require('../../../middleware/auth');
const { asyncHandler, AppError } = require('../../../middleware/errorHandler');
const { parsePositiveInt } = require('../../platform/validation');

// GET /api/branches (or /api/branch) — returns active branch info
router.get('/', authMiddleware, requireBranch, asyncHandler(async (req, res) => {
  const activeBranchId = req.user.role === 'admin'
    ? (req.query.branch_id !== undefined && req.query.branch_id !== ''
      ? parsePositiveInt(req.query.branch_id, 'branch_id')
      : (getUserBranchId(req.user) || 1))
    : req.userBranchId;

  const bRes = await db.query('SELECT id, name, code, location, phone, created_at FROM branches WHERE id = $1', [activeBranchId]);
  if (!bRes.rows.length) {
    throw new AppError(404, 'BRANCH_NOT_FOUND', `Branch ${activeBranchId} not found.`);
  }
  const branchInfo = bRes.rows[0];

  let whatsapp = config.defaultWhatsapp;
  try {
    const waSetting = await db.query("SELECT value FROM settings WHERE key = 'admin_whatsapp_number'");
    if (waSetting.rows.length > 0 && waSetting.rows[0].value) whatsapp = waSetting.rows[0].value;
  } catch (settingsErr) {
    console.warn('settings table error (using fallback):', settingsErr.message);
  }

  res.json({ ...branchInfo, whatsapp });
}));

// GET /api/branches/list — returns all branches
router.get('/list', authMiddleware, asyncHandler(async (req, res) => {
  const result = await db.query('SELECT id, name, location FROM branches ORDER BY id');
  res.json(result.rows);
}));

module.exports = router;