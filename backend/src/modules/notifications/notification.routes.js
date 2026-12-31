const express = require('express');
const router = express.Router();
const db = require('../../../database.js');
const { authMiddleware } = require('../../../middleware/auth');
const { asyncHandler } = require('../../../middleware/errorHandler');

router.get('/pending-count', authMiddleware, asyncHandler(async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.json({ count: 0, transfer_count: 0 });
  }
  const [salesRes, transferRes] = await Promise.all([
    db.query(`SELECT COUNT(*)::int AS count FROM sales WHERE payment_status = 'pending_payment'`),
    db.query(`SELECT COUNT(*)::int AS count FROM transfers WHERE status IN ('received', 'cancelled', 'issue_reported') AND admin_seen = false`)
  ]);

  res.json({
    count: salesRes.rows[0].count,
    transfer_count: transferRes.rows[0].count
  });
}));

module.exports = router;