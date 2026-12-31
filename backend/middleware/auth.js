const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const db = require('../database.js');
const { config } = require('../src/config');
const { AppError } = require('./errorHandler');

const DEVICE_COOKIE_NAME = 'autopak_device';

function hashDeviceToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function parseCookies(req) {
  const header = req.headers.cookie;
  if (!header) return {};
  return header.split(';').reduce((acc, part) => {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const rawValue = part.slice(idx + 1).trim();
      let v = rawValue;
      try {
        v = decodeURIComponent(rawValue);
      } catch (_) {
        // Leave malformed percent-encoded cookie values raw instead of crashing
      }
      if (k) acc[k] = v;
    }
    return acc;
  }, {});
}

function extractAuthToken(req) {
  const xAuth = req.headers['x-auth-token'];
  if (typeof xAuth === 'string' && xAuth.trim()) {
    return xAuth.trim();
  }
  const authHeader = req.headers['authorization'];
  if (typeof authHeader === 'string') {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match && match[1].trim()) {
      return match[1].trim();
    }
  }
  return null;
}

async function getAuthorizedDevice(req) {
  const cookies = parseCookies(req);
  const rawToken = cookies[DEVICE_COOKIE_NAME];
  if (!rawToken) return null;

  const tokenHash = hashDeviceToken(rawToken);
  const res = await db.query(
    `SELECT id, device_label, branch_id
     FROM authorized_devices
     WHERE token_hash = $1
       AND is_active = true
       AND (expires_at IS NULL OR expires_at > NOW())`,
    [tokenHash]
  );
  if (!res.rows.length) return null;

  db.query('UPDATE authorized_devices SET last_seen_at = NOW() WHERE id = $1', [res.rows[0].id]).catch(() => {});
  return res.rows[0];
}

async function deviceGate(req, res, next) {
  try {
    const device = await getAuthorizedDevice(req);
    if (!device) {
      res.clearCookie(DEVICE_COOKIE_NAME, { path: '/' });
      return res.status(403).json({
        error: 'This terminal is not authorized. Enter an enrollment code to continue.',
        code: 'DEVICE_NOT_AUTHORIZED'
      });
    }
    req.device = device;
    next();
  } catch (err) {
    next(err);
  }
}

function authMiddleware(req, res, next) {
  const token = extractAuthToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized. No token provided.', code: 'AUTH_REQUIRED' });
  }

  try {
    req.user = jwt.verify(token, config.jwtSecret);
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token.', code: 'INVALID_TOKEN' });
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'Access denied. Insufficient privileges.',
        code: 'FORBIDDEN'
      });
    }
    next();
  };
}

const adminOnly = requireRole('admin');

function getUserBranchId(user) {
  if (!user || user.branch_id === undefined || user.branch_id === null || user.branch_id === '') {
    return null;
  }
  const branchId = Number(user.branch_id);
  return Number.isInteger(branchId) && branchId > 0 ? branchId : null;
}

function requireBranch(req, res, next) {
  if (req.user && req.user.role === 'admin') return next();
  const branchId = getUserBranchId(req.user);
  if (!branchId) {
    return next(new AppError(403, 'BRANCH_REQUIRED', 'Your account has no assigned branch. Contact an administrator.'));
  }
  req.userBranchId = branchId;
  next();
}

function getClientIp(req) {
  let clientIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || '';
  if (clientIp.startsWith('::ffff:')) clientIp = clientIp.substring(7);
  return clientIp;
}

module.exports = {
  authMiddleware,
  requireRole,
  adminOnly,
  requireBranch,
  getUserBranchId,
  extractAuthToken,
  parseCookies,
  getClientIp,
  deviceGate,
  getAuthorizedDevice,
  hashDeviceToken,
  DEVICE_COOKIE_NAME
};