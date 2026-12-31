const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const crypto = require('node:crypto');

// Set deterministic env BEFORE requiring app/config
const TEST_JWT_SECRET = 'test-secret-with-at-least-32-characters-123456';
const TEST_MASTER_KEY = 'test-master-key-xyz-987654';
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgres://stub:stub@127.0.0.1:5432/stub';
process.env.JWT_SECRET = TEST_JWT_SECRET;
process.env.ADMIN_MASTER_KEY = TEST_MASTER_KEY;
process.env.VAT_RATE = '0.16';
process.env.DEV_BYPASS_AUTH = 'true'; // Must be completely ignored!

const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { loadConfig } = require('../src/config');
const db = require('../database.js');
const { hashDeviceToken } = require('../middleware/auth.js');
const { app } = require('../server.js');

const VALID_DEVICE_RAW = 'valid-device-raw-token-abc';
const VALID_DEVICE_HASH = hashDeviceToken(VALID_DEVICE_RAW);
const DEVICE_COOKIE = `autopak_device=${VALID_DEVICE_RAW}`;

function signUser(payload) {
  return jwt.sign(payload, TEST_JWT_SECRET, { expiresIn: '1h' });
}

const TOKENS = {
  admin: signUser({ id: 'u-admin', username: 'admin', role: 'admin', branch_id: null, permissions: [] }),
  cashierB1: signUser({ id: 'u-cash1', username: 'cashier1', role: 'cashier', branch_id: 1, permissions: ['pending-payments'] }),
  cashierB2: signUser({ id: 'u-cash2', username: 'cashier2', role: 'cashier', branch_id: 2, permissions: ['pending-payments'] }),
  staffB1: signUser({ id: 'u-staff1', username: 'staff1', role: 'staff', branch_id: 1, permissions: ['pos', 'transfers'] }),
  staffNoBranch: signUser({ id: 'u-staff0', username: 'staff0', role: 'staff', branch_id: null, permissions: ['pos'] })
};

let server;
let baseUrl;
let queryLog = [];
let mockQueryHandler = async () => ({ rows: [], rowCount: 0 });
let originalQuery;
let originalConnect;
let adminPasswordHash;

async function defaultQueryRouter(sql, params = []) {
  queryLog.push({ sql, params });
  const normalized = sql.replace(/\s+/g, ' ').trim();

  if (normalized.includes('FROM authorized_devices') && normalized.includes('token_hash = $1')) {
    if (params[0] === VALID_DEVICE_HASH) {
      return { rows: [{ id: 10, device_label: 'POS-1', branch_id: 1 }], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  }
  if (normalized.startsWith('UPDATE authorized_devices SET last_seen_at')) {
    return { rows: [], rowCount: 1 };
  }
  return mockQueryHandler(normalized, params);
}

before(async () => {
  adminPasswordHash = await bcrypt.hash('StrongAdminPass!123', 4);
  originalQuery = db.query;
  originalConnect = db.connect;

  db.query = (sql, params) => defaultQueryRouter(sql, params);
  db.connect = async () => ({
    query: (sql, params) => defaultQueryRouter(sql, params),
    release: () => {}
  });

  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  db.query = originalQuery;
  db.connect = originalConnect;
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  queryLog = [];
  mockQueryHandler = async () => ({ rows: [], rowCount: 0 });
});

async function api(urlPath, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.device !== false && !headers.Cookie) {
    headers.Cookie = DEVICE_COOKIE;
  }
  if (options.body && typeof options.body === 'object' && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }
  const res = await fetch(`${baseUrl}${urlPath}`, { ...options, headers });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, headers: res.headers, text, json };
}

describe('Phase 0 verification suite', () => {
  test('config refuses to boot when required vars are missing or weak in prod', () => {
    assert.throws(() => loadConfig({}), /DATABASE_URL/);
    assert.throws(() => loadConfig({ DATABASE_URL: 'postgres://x' }), /JWT_SECRET/);
    assert.throws(
      () => loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x', JWT_SECRET: 'short' }),
      /at least 32 characters/
    );
    assert.throws(
      () => loadConfig({ DATABASE_URL: 'postgres://x', JWT_SECRET: 'ok', VAT_RATE: '1.5' }),
      /VAT_RATE/
    );
    const cfg = loadConfig({ DATABASE_URL: 'postgres://x', JWT_SECRET: 'a'.repeat(32), VAT_RATE: '0.16' });
    assert.equal(cfg.vatRate, 0.16);
    assert.equal(cfg.dbSslRejectUnauthorized, true);
  });

  test('R1: malformed cookie does not crash the server', async () => {
    const res1 = await api('/', { device: false, headers: { Cookie: 'autopak_device=%' } });
    assert.equal(res1.status, 200);
    assert.match(res1.text, /Terminal|Enrollment|enroll/i);

    const res2 = await api('/api/health', { device: false });
    assert.equal(res2.status, 200);
    assert.equal(res2.json.status, 'ok');
  });

  test('S2: DEV_BYPASS_AUTH=true is ignored on device gate and auth middleware', async () => {
    const noDevice = await api('/api/branches', { device: false });
    assert.equal(noDevice.status, 403);
    assert.equal(noDevice.json.code, 'DEVICE_NOT_AUTHORIZED');

    const noToken = await api('/api/branches');
    assert.equal(noToken.status, 401);
  });

  test('S4: both X-Auth-Token and Authorization: Bearer work; empty Bearer fails', async () => {
    mockQueryHandler = async (sql) => {
      if (sql.includes('FROM branches WHERE id = $1')) return { rows: [{ id: 1, name: 'NRB' }], rowCount: 1 };
      if (sql.includes("FROM settings WHERE key = 'admin_whatsapp_number'")) return { rows: [{ value: '+254700000000' }], rowCount: 1 };
      if (sql.includes('FROM sales WHERE payment_status =')) return { rows: [{ count: 2 }], rowCount: 1 };
      if (sql.includes('FROM transfers WHERE status IN')) return { rows: [{ count: 1 }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    };

    const r1 = await api('/api/branches', { headers: { 'X-Auth-Token': TOKENS.staffB1 } });
    assert.equal(r1.status, 200);
    assert.equal(r1.json.name, 'NRB');

    const r2 = await api('/api/branches', { headers: { Authorization: `Bearer ${TOKENS.staffB1}` } });
    assert.equal(r2.status, 200);
    assert.equal(r2.json.name, 'NRB');

    const r3 = await api('/api/notifications/pending-count', { headers: { Authorization: `Bearer ${TOKENS.admin}` } });
    assert.equal(r3.status, 200);
    assert.equal(r3.json.count, 2);
    assert.equal(r3.json.transfer_count, 1);

    const r4 = await api('/api/branches', { headers: { Authorization: 'Bearer   ' } });
    assert.equal(r4.status, 401);
  });

  test('R2: PUT /api/transfers/mark-seen succeeds for both staff and admin', async () => {
    const staffRes = await api('/api/transfers/mark-seen', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${TOKENS.staffB1}` }
    });
    assert.equal(staffRes.status, 200);
    assert.deepEqual(staffRes.json, { success: true });

    const adminRes = await api('/api/transfers/mark-seen', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${TOKENS.admin}` }
    });
    assert.equal(adminRes.status, 200);
    assert.deepEqual(adminRes.json, { success: true });
    assert.ok(queryLog.some(q => q.sql.includes("UPDATE transfers SET admin_seen = true")));
  });

  test('B1/validation: sales ignores client vat_rate, rejects bad qty, negative amounts, and missing branch', async () => {
    mockQueryHandler = async (sql) => {
      if (sql.includes('SELECT id FROM sales WHERE idempotency_key')) return { rows: [], rowCount: 0 };
      if (sql.includes('SELECT id, name, price FROM products')) return { rows: [{ id: 'p1', name: 'Pipe', price: 100 }], rowCount: 1 };
      if (sql.includes('SELECT stock FROM branch_stock')) return { rows: [{ stock: 50 }], rowCount: 1 };
      if (sql.includes('INSERT INTO sales')) return { rows: [], rowCount: 1 };
      if (sql.includes('INSERT INTO sale_items')) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    };

    const ok = await api('/api/sales', {
      method: 'POST',
      headers: { 'X-Auth-Token': TOKENS.staffB1 },
      body: {
        idempotency_key: 'idem-1',
        vat_rate: 0, // Must be ignored in favor of server 0.16!
        items: [{ productId: 'p1', quantity: 2 }],
        paymentMethod: 'cash',
        cash_amount: 232
      }
    });
    assert.equal(ok.status, 201);
    assert.equal(ok.json.vat_rate, 0.16);
    assert.equal(ok.json.subtotal, 200);
    assert.equal(ok.json.vat_amount, 32);
    assert.equal(ok.json.total, 232);

    const badQty = await api('/api/sales', {
      method: 'POST',
      headers: { 'X-Auth-Token': TOKENS.staffB1 },
      body: { idempotency_key: 'idem-2', items: [{ productId: 'p1', quantity: -1 }] }
    });
    assert.equal(badQty.status, 400);

    const negAmt = await api('/api/sales', {
      method: 'POST',
      headers: { 'X-Auth-Token': TOKENS.staffB1 },
      body: { idempotency_key: 'idem-3', items: [{ productId: 'p1', quantity: 1 }], cash_amount: -50 }
    });
    assert.equal(negAmt.status, 400);

    const noBranch = await api('/api/sales', {
      method: 'POST',
      headers: { 'X-Auth-Token': TOKENS.staffNoBranch },
      body: { idempotency_key: 'idem-4', items: [{ productId: 'p1', quantity: 1 }] }
    });
    assert.equal(noBranch.status, 403);
  });

  test('S3/payments: pending SQL spacing, RBAC, branch check, self-approval, negative amounts, guarded stock', async () => {
    const saleB1ByStaff = {
      id: 'sale-1', branch_id: 1, total: 100, payment_status: 'pending_payment',
      paymentmethod: 'cash', created_by: 'staff1', customer_id: null
    };
    const saleB1ByCashier1 = { ...saleB1ByStaff, id: 'sale-self', created_by: 'cashier1' };
    const saleApproved = { ...saleB1ByStaff, id: 'sale-done', payment_status: 'approved' };

    let stockRowCount = 1;
    let dupRefExists = false;

    mockQueryHandler = async (sql, params) => {
      if (sql.includes("WHERE s.payment_status = 'pending_payment' AND s.branch_id = $1")) {
        return { rows: [saleB1ByStaff], rowCount: 1 };
      }
      if (sql.includes('SELECT * FROM sales WHERE id = $1 FOR UPDATE') || sql.includes('SELECT id, branch_id, created_by, payment_status FROM sales WHERE id = $1 FOR UPDATE')) {
        if (params[0] === 'sale-1') return { rows: [saleB1ByStaff], rowCount: 1 };
        if (params[0] === 'sale-self') return { rows: [saleB1ByCashier1], rowCount: 1 };
        if (params[0] === 'sale-done') return { rows: [saleApproved], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('SELECT id FROM sales WHERE UPPER(TRIM(payment_reference))')) {
        return dupRefExists ? { rows: [{ id: 'other' }], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      if (sql.includes('SELECT * FROM sale_items WHERE saleid = $1')) {
        return { rows: [{ productid: 'p1', productname: 'Pipe', quantity: 2, price: 50 }], rowCount: 1 };
      }
      if (sql.includes('UPDATE branch_stock SET stock = stock - $1') && sql.includes('AND stock >= $1')) {
        return { rows: [], rowCount: stockRowCount };
      }
      if (sql.includes("UPDATE sales SET payment_status = 'approved'")) {
        return { rows: [{ ...saleB1ByStaff, payment_status: 'approved' }], rowCount: 1 };
      }
      if (sql.includes("UPDATE sales SET payment_status = 'rejected'")) {
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    };

    // Pending SQL has proper space before AND
    const pendingRes = await api('/api/payments/pending', { headers: { 'X-Auth-Token': TOKENS.cashierB1 } });
    assert.equal(pendingRes.status, 200);
    assert.equal(pendingRes.json.length, 1);

    // Staff cannot approve or reject
    assert.equal((await api('/api/payments/sale-1/approve', { method: 'PUT', headers: { 'X-Auth-Token': TOKENS.staffB1 }, body: { cash_amount: 100 } })).status, 403);
    assert.equal((await api('/api/payments/sale-1/reject', { method: 'PUT', headers: { 'X-Auth-Token': TOKENS.staffB1 } })).status, 403);

    // Wrong branch cashier forbidden
    assert.equal((await api('/api/payments/sale-1/approve', { method: 'PUT', headers: { 'X-Auth-Token': TOKENS.cashierB2 }, body: { cash_amount: 100 } })).status, 403);
    assert.equal((await api('/api/payments/sale-1/reject', { method: 'PUT', headers: { 'X-Auth-Token': TOKENS.cashierB2 } })).status, 403);

    // Self-approval / self-reject forbidden for cashier
    assert.equal((await api('/api/payments/sale-self/approve', { method: 'PUT', headers: { 'X-Auth-Token': TOKENS.cashierB1 }, body: { cash_amount: 100 } })).status, 403);
    assert.equal((await api('/api/payments/sale-self/reject', { method: 'PUT', headers: { 'X-Auth-Token': TOKENS.cashierB1 } })).status, 403);

    // Negative amount rejected
    assert.equal((await api('/api/payments/sale-1/approve', { method: 'PUT', headers: { 'X-Auth-Token': TOKENS.cashierB1 }, body: { cash_amount: -10, mpesa_amount: 110, payment_reference: 'REF1' } })).status, 400);

    // Double approve -> 409
    assert.equal((await api('/api/payments/sale-done/approve', { method: 'PUT', headers: { 'X-Auth-Token': TOKENS.cashierB1 }, body: { cash_amount: 100 } })).status, 409);

    // Duplicate ref -> 409
    dupRefExists = true;
    const dupRes = await api('/api/payments/sale-1/approve', {
      method: 'PUT',
      headers: { 'X-Auth-Token': TOKENS.cashierB1 },
      body: { paymentMethod: 'mobile_money', mpesa_amount: 100, payment_reference: 'MP123' }
    });
    assert.equal(dupRes.status, 409);
    dupRefExists = false;

    // Insufficient stock via guarded UPDATE -> 409
    stockRowCount = 0;
    const lowStock = await api('/api/payments/sale-1/approve', {
      method: 'PUT',
      headers: { 'X-Auth-Token': TOKENS.cashierB1 },
      body: { cash_amount: 100 }
    });
    assert.equal(lowStock.status, 409);
    assert.equal(lowStock.json.code, 'INSUFFICIENT_STOCK');
    stockRowCount = 1;

    // Valid approve by branch 1 cashier -> 200
    const approved = await api('/api/payments/sale-1/approve', {
      method: 'PUT',
      headers: { 'X-Auth-Token': TOKENS.cashierB1 },
      body: { cash_amount: 100, cash_tendered: 150 }
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.json.success, true);
    assert.ok(queryLog.some(q => q.sql.includes('UPDATE branch_stock SET stock = stock - $1') && q.sql.includes('AND stock >= $1')));
  });

  test('S3/transfers: branch isolation, negative qty blocked, guarded stock, receive/cancel auth', async () => {
    const trf1to2 = { id: 'trf-1', from_branch_id: 1, to_branch_id: 2, status: 'pending' };
    const trfDone = { id: 'trf-done', from_branch_id: 1, to_branch_id: 2, status: 'received' };
    let stockRowCount = 1;

    mockQueryHandler = async (sql, params) => {
      if (sql.includes('FROM transfers t') && sql.includes('WHERE t.from_branch_id = $1 OR t.to_branch_id = $1')) {
        return { rows: [trf1to2], rowCount: 1 };
      }
      if (sql.includes('FROM transfer_items ti')) return { rows: [], rowCount: 0 };
      if (sql.includes('SELECT name, barcode FROM products')) return { rows: [{ name: 'Pipe', barcode: '123' }], rowCount: 1 };
      if (sql.includes('UPDATE branch_stock SET stock = stock - $1') && sql.includes('AND stock >= $1')) {
        return { rows: [], rowCount: stockRowCount };
      }
      if (sql.includes('SELECT id, name FROM branches WHERE id = ANY')) {
        return { rows: [{ id: 1, name: 'B1' }, { id: 2, name: 'B2' }], rowCount: 2 };
      }
      if (sql.includes('SELECT * FROM transfers WHERE id = $1 FOR UPDATE')) {
        if (params[0] === 'trf-1') return { rows: [trf1to2], rowCount: 1 };
        if (params[0] === 'trf-done') return { rows: [trfDone], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('SELECT * FROM transfer_items WHERE transfer_id = $1')) {
        return { rows: [{ product_id: 'p1', quantity: 5 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    };

    // GET scoped to user branch
    const listRes = await api('/api/transfers', { headers: { 'X-Auth-Token': TOKENS.staffB1 } });
    assert.equal(listRes.status, 200);
    assert.ok(queryLog.some(q => q.sql.includes('WHERE t.from_branch_id = $1 OR t.to_branch_id = $1')));

    // Cannot pull from another branch
    const wrongSrc = await api('/api/transfers', {
      method: 'POST',
      headers: { 'X-Auth-Token': TOKENS.staffB1 },
      body: { from_branch_id: 2, to_branch_id: 1, items: [{ product_id: 'p1', quantity: 2 }] }
    });
    assert.equal(wrongSrc.status, 403);

    // Negative qty rejected
    const negQty = await api('/api/transfers', {
      method: 'POST',
      headers: { 'X-Auth-Token': TOKENS.staffB1 },
      body: { from_branch_id: 1, to_branch_id: 2, items: [{ product_id: 'p1', quantity: -5 }] }
    });
    assert.equal(negQty.status, 400);

    // Insufficient stock -> 409
    stockRowCount = 0;
    const lowStock = await api('/api/transfers', {
      method: 'POST',
      headers: { 'X-Auth-Token': TOKENS.staffB1 },
      body: { from_branch_id: 1, to_branch_id: 2, items: [{ product_id: 'p1', quantity: 5 }] }
    });
    assert.equal(lowStock.status, 409);
    stockRowCount = 1;

    // Sender branch cannot receive its own outgoing transfer; receiver branch can
    assert.equal((await api('/api/transfers/trf-1/receive', { method: 'PUT', headers: { 'X-Auth-Token': TOKENS.staffB1 } })).status, 403);
    assert.equal((await api('/api/transfers/trf-1/receive', { method: 'PUT', headers: { 'X-Auth-Token': TOKENS.cashierB2 } })).status, 200);

    // Double receive -> 409
    assert.equal((await api('/api/transfers/trf-done/receive', { method: 'PUT', headers: { 'X-Auth-Token': TOKENS.cashierB2 } })).status, 409);
  });

  test('S3/reports & customers: report branch isolation, security_pin omitted, customer-prices admin-only', async () => {
    mockQueryHandler = async (sql) => {
      if (sql.includes('COUNT(s.id)')) return { rows: [{ total_sales: 0, total_amount: 0 }], rowCount: 1 };
      if (sql.includes('total_pipes_sold')) return { rows: [{ total_pipes_sold: 0, total_sacks_sold: 0 }], rowCount: 1 };
      if (sql.includes('information_schema.tables')) return { rows: [{ exists: true }], rowCount: 1 };
      if (sql.includes('FROM customers')) return { rows: [{ id: 'c1', name: 'Acme' }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    };

    // Staff cannot query branch 2 report
    assert.equal((await api('/api/reports/sales-summary?branch_id=2', { headers: { 'X-Auth-Token': TOKENS.staffB1 } })).status, 403);
    assert.equal((await api('/api/reports/sales-summary', { headers: { 'X-Auth-Token': TOKENS.staffNoBranch } })).status, 403);
    const ownReport = await api('/api/reports/sales-summary', { headers: { 'X-Auth-Token': TOKENS.staffB1 } });
    assert.equal(ownReport.status, 200);
    assert.ok(queryLog.some(q => q.sql.includes('s.branch_id = $1') && q.params[0] === 1));

    // Customers never selects * or security_pin
    const custRes = await api('/api/customers', { headers: { 'X-Auth-Token': TOKENS.staffB1 } });
    assert.equal(custRes.status, 200);
    const custQuery = queryLog.find(q => q.sql.includes('FROM customers'));
    assert.ok(custQuery);
    assert.ok(!custQuery.sql.includes('SELECT *'));
    assert.ok(!custQuery.sql.includes('security_pin'));

    // customer-prices admin-only + rejects negative price
    assert.equal((await api('/api/customers/customer-prices', {
      method: 'POST',
      headers: { 'X-Auth-Token': TOKENS.staffB1 },
      body: { customer_id: 'c1', product_id: 'p1', custom_price: 50 }
    })).status, 403);

    assert.equal((await api('/api/customers/customer-prices', {
      method: 'POST',
      headers: { 'X-Auth-Token': TOKENS.admin },
      body: { customer_id: 'c1', product_id: 'p1', custom_price: -1 }
    })).status, 400);

    assert.equal((await api('/api/customers/customer-prices', {
      method: 'POST',
      headers: { 'X-Auth-Token': TOKENS.admin },
      body: { customer_id: 'c1', product_id: 'p1', custom_price: 75 }
    })).status, 200);
  });

  test('S3/users: role whitelist, branch required, self-delete and last-admin protection', async () => {
    mockQueryHandler = async (sql, params) => {
      if (sql.includes('SELECT id, role FROM users WHERE id = $1')) {
        if (params[0] === 'u-last-admin') return { rows: [{ id: 'u-last-admin', role: 'admin' }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes("SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin'")) {
        return { rows: [{ count: 1 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    };

    assert.equal((await api('/api/users', {
      method: 'POST',
      headers: { 'X-Auth-Token': TOKENS.admin },
      body: { username: 'bad', password: 'password123', role: 'superadmin', branch_id: 1 }
    })).status, 400);

    assert.equal((await api('/api/users', {
      method: 'POST',
      headers: { 'X-Auth-Token': TOKENS.admin },
      body: { username: 'cash', password: 'password123', role: 'cashier' }
    })).status, 400);

    assert.equal((await api('/api/users/u-admin', {
      method: 'DELETE',
      headers: { 'X-Auth-Token': TOKENS.admin }
    })).status, 400);

    assert.equal((await api('/api/users/u-last-admin', {
      method: 'DELETE',
      headers: { 'X-Auth-Token': TOKENS.admin }
    })).status, 409);

    assert.equal((await api('/api/users', {
      method: 'POST',
      headers: { 'X-Auth-Token': TOKENS.admin },
      body: { id: 'u-last-admin', username: 'admin', role: 'staff', branch_id: 1 }
    })).status, 409);
  });

  test('S5/devices: atomic enrollment code claim and generic admin-override error with temp expiry', async () => {
    let codeClaimed = false;
    mockQueryHandler = async (sql, params) => {
      if (sql.includes('UPDATE device_enrollment_codes SET used_at = NOW()')) {
        if (codeClaimed) return { rows: [], rowCount: 0 };
        codeClaimed = true;
        return { rows: [{ id: 1, branch_id: 1, device_label: 'POS-NEW' }], rowCount: 1 };
      }
      if (sql.includes('SELECT id, password, role FROM users')) {
        return { rows: [{ id: 'u-admin', password: adminPasswordHash, role: 'admin' }], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO authorized_devices')) {
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    };

    const [first, second] = await Promise.all([
      api('/api/devices/enroll', { device: false, method: 'POST', body: { code: 'POS-ABC123' } }),
      api('/api/devices/enroll', { device: false, method: 'POST', body: { code: 'POS-ABC123' } })
    ]);
    const statuses = [first.status, second.status].sort();
    assert.deepEqual(statuses, [200, 400]);

    const badKey = await api('/api/devices/admin-override', {
      device: false,
      method: 'POST',
      body: { username: 'admin', password: 'StrongAdminPass!123', master_key: 'wrong-key' }
    });
    const badPass = await api('/api/devices/admin-override', {
      device: false,
      method: 'POST',
      body: { username: 'admin', password: 'wrong-password', master_key: TEST_MASTER_KEY }
    });
    assert.equal(badKey.status, 403);
    assert.equal(badPass.status, 403);
    assert.equal(badKey.json.error, badPass.json.error);

    const tempOk = await api('/api/devices/admin-override', {
      device: false,
      method: 'POST',
      body: { username: 'admin', password: 'StrongAdminPass!123', master_key: TEST_MASTER_KEY, temporary: true }
    });
    assert.equal(tempOk.status, 200);
    assert.ok(queryLog.some(q => q.sql.includes("INTERVAL '4 hours'")));
  });

  test('S6: unexpected DB errors do not leak raw SQL messages; invalid JSON returns 400', async () => {
    mockQueryHandler = async () => {
      throw new Error('relation "internal_secret_table" does not exist');
    };
    const errRes = await api('/api/customers', { headers: { 'X-Auth-Token': TOKENS.admin } });
    assert.equal(errRes.status, 500);
    assert.ok(!errRes.text.includes('internal_secret_table'));
    assert.ok(errRes.json.request_id);

    const badJson = await api('/api/sales', {
      method: 'POST',
      headers: { 'X-Auth-Token': TOKENS.staffB1, 'Content-Type': 'application/json' },
      body: '{not-valid-json'
    });
    assert.equal(badJson.status, 400);
    assert.equal(badJson.json.code, 'INVALID_JSON');
  });

  test('B2: mpesa-stk-demo is disabled when NODE_ENV=production', () => {
    const script = `
      const http = require('node:http');
      const jwt = require('jsonwebtoken');
      const db = require('./database.js');
      const { hashDeviceToken } = require('./middleware/auth.js');
      const { app } = require('./server.js');
      const raw = 'prod-dev';
      const hash = hashDeviceToken(raw);
      db.query = async (sql, params) => {
        if (sql.includes('FROM authorized_devices')) return { rows: [{ id: 1, branch_id: 1 }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      };
      const server = app.listen(0, '127.0.0.1', async () => {
        const token = jwt.sign({ id: 'u1', role: 'staff', branch_id: 1 }, process.env.JWT_SECRET);
        const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/payments/mpesa-stk-demo', {
          method: 'POST',
          headers: { Cookie: 'autopak_device=' + raw, 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify({ phone: '0700000000', amount: 100 })
        });
        console.log('STATUS:' + res.status);
        server.close(() => process.exit(res.status === 404 ? 0 : 1));
      });
    `;
    const child = spawnSync(process.execPath, ['-e', script], {
      cwd: path.resolve(__dirname, '..'),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://stub:stub@127.0.0.1:5432/stub',
        JWT_SECRET: 'a'.repeat(40)
      },
      encoding: 'utf8'
    });
    assert.equal(child.status, 0, child.stdout + child.stderr);
    assert.match(child.stdout, /STATUS:404/);
  });

  test('S1: db.init refuses to seed admin123 when INITIAL_ADMIN_PASSWORD is unset', async () => {
    const { Pool } = require('pg');
    const origPoolQuery = Pool.prototype.query;
    Pool.prototype.query = async (sql) => {
      if (sql.includes('SELECT COUNT(*)::int FROM branches')) return { rows: [{ count: 2 }], rowCount: 1 };
      if (sql.includes("SELECT id FROM users WHERE LOWER(username) = 'admin'")) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    };
    try {
      await assert.rejects(() => db.init(), /INITIAL_ADMIN_PASSWORD/);
    } finally {
      Pool.prototype.query = origPoolQuery;
    }
  });
});
