const express = require('express');
const router = express.Router();
const { randomUUID } = require('crypto');
const db = require('../../../database.js');
const { authMiddleware, adminOnly, requireBranch, getUserBranchId } = require('../../../middleware/auth');
const { asyncHandler, AppError } = require('../../../middleware/errorHandler');
const { parsePositiveInt, parsePositiveNumber, parseNonNegativeNumber } = require('../../platform/validation');

// GET /api/products
router.get('/', authMiddleware, requireBranch, asyncHandler(async (req, res) => {
  const branchId = req.user.role === 'admin'
    ? (req.query.branch_id !== undefined && req.query.branch_id !== ''
      ? parsePositiveInt(req.query.branch_id, 'branch_id')
      : (getUserBranchId(req.user) || 1))
    : req.userBranchId;

  const result = await db.query(
    `SELECT p.*, COALESCE(bs.stock, 0)::real AS stock
     FROM products p
     LEFT JOIN branch_stock bs ON p.id = bs.product_id AND bs.branch_id = $1
     ORDER BY p.name`,
    [branchId]
  );
  res.json(result.rows);
}));

// POST /api/products (Create)
router.post('/', authMiddleware, adminOnly, asyncHandler(async (req, res) => {
  const id = randomUUID();
  const { name, price, wholesale_price, distributor_price, category, stock, barcode, attributes } = req.body || {};
  if (typeof name !== 'string' || !name.trim()) {
    throw new AppError(400, 'INVALID_INPUT', 'Product name is required.');
  }
  const parsedPrice = parseNonNegativeNumber(price, 'price');
  if (price === undefined || price === null || price === '') {
    throw new AppError(400, 'INVALID_INPUT', 'Product price is required.');
  }
  const parsedWholesale = (wholesale_price !== undefined && wholesale_price !== null && wholesale_price !== '')
    ? parseNonNegativeNumber(wholesale_price, 'wholesale_price')
    : null;
  const parsedDistributor = (distributor_price !== undefined && distributor_price !== null && distributor_price !== '')
    ? parseNonNegativeNumber(distributor_price, 'distributor_price')
    : null;
  const targetBranch = getUserBranchId(req.user) || 1;
  const initialStock = parseNonNegativeNumber(stock, 'stock', 0);

  await db.query(
    `INSERT INTO products (id, name, price, wholesale_price, distributor_price, stock, category, barcode, attributes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
    [id, name.trim(), parsedPrice, parsedWholesale, parsedDistributor, initialStock, category, barcode, JSON.stringify(attributes || {})]
  );

  const branches = await db.query("SELECT id FROM branches");
  for (const b of branches.rows) {
    const bStock = b.id === targetBranch ? initialStock : 0;
    await db.query(
      `INSERT INTO branch_stock (branch_id, product_id, stock) VALUES ($1, $2, $3)`,
      [b.id, id, bStock]
    );
  }

  res.status(201).json({ id, name: name.trim(), price: parsedPrice, stock: initialStock });
}));

router.get('/categories', authMiddleware, asyncHandler(async (req, res) => {
  const result = await db.query('SELECT * FROM product_categories ORDER BY name');
  res.json(result.rows);
}));

router.post('/categories', authMiddleware, adminOnly, asyncHandler(async (req, res) => {
  const { name, attributes_schema } = req.body || {};
  if (typeof name !== 'string' || !name.trim()) {
    throw new AppError(400, 'INVALID_INPUT', 'Category name is required.');
  }

  const result = await db.query(
    `INSERT INTO product_categories (name, attributes_schema)
     VALUES ($1, $2::jsonb)
     ON CONFLICT (name) DO UPDATE SET attributes_schema = EXCLUDED.attributes_schema
     RETURNING *`,
    [name.trim(), JSON.stringify(attributes_schema || [])]
  );
  res.status(201).json(result.rows[0]);
}));

router.delete('/categories/:id', authMiddleware, adminOnly, asyncHandler(async (req, res) => {
  await db.query('DELETE FROM product_categories WHERE id = $1', [req.params.id]);
  res.json({ success: true });
}));

// PUT /api/products/:id (Update)
router.put('/:id', authMiddleware, adminOnly, asyncHandler(async (req, res) => {
  const { name, price, wholesale_price, distributor_price, category, stock, barcode, attributes } = req.body || {};
  if (typeof name !== 'string' || !name.trim()) {
    throw new AppError(400, 'INVALID_INPUT', 'Product name is required.');
  }
  const parsedPrice = parseNonNegativeNumber(price, 'price');
  if (price === undefined || price === null || price === '') {
    throw new AppError(400, 'INVALID_INPUT', 'Product price is required.');
  }
  const parsedWholesale = (wholesale_price !== undefined && wholesale_price !== null && wholesale_price !== '')
    ? parseNonNegativeNumber(wholesale_price, 'wholesale_price')
    : null;
  const parsedDistributor = (distributor_price !== undefined && distributor_price !== null && distributor_price !== '')
    ? parseNonNegativeNumber(distributor_price, 'distributor_price')
    : null;
  const targetBranch = getUserBranchId(req.user) || 1;

  await db.query(
    `UPDATE products
     SET name=$1, price=$2, wholesale_price=$3, distributor_price=$4, category=$5, barcode=$6, attributes = $8::jsonb, updated_at=NOW()
     WHERE id=$7`,
    [name.trim(), parsedPrice, parsedWholesale, parsedDistributor, category, barcode, req.params.id, JSON.stringify(attributes || {})]
  );

  if (stock !== undefined && stock !== null && stock !== '') {
    const parsedStock = parseNonNegativeNumber(stock, 'stock');
    await db.query(
      `INSERT INTO branch_stock (branch_id, product_id, stock) VALUES ($1, $2, $3)
       ON CONFLICT (branch_id, product_id) DO UPDATE SET stock = $3`,
      [targetBranch, req.params.id, parsedStock]
    );
    // Keep master stock in sync for the primary branch
    if (targetBranch === 1) {
      await db.query(`UPDATE products SET stock = $1 WHERE id = $2`, [parsedStock, req.params.id]);
    }
  }

  res.json({ success: true });
}));

// DELETE /api/products/:id
router.delete('/:id', authMiddleware, adminOnly, asyncHandler(async (req, res) => {
  await db.query('DELETE FROM branch_stock WHERE product_id = $1', [req.params.id]);
  await db.query('DELETE FROM products WHERE id = $1', [req.params.id]);
  res.json({ success: true });
}));

// POST /api/products/bulk-tier-prices
router.post('/bulk-tier-prices', authMiddleware, adminOnly, asyncHandler(async (req, res) => {
  const { updates } = req.body || {};
  if (!Array.isArray(updates) || !updates.length) {
    throw new AppError(400, 'INVALID_INPUT', 'No updates provided.');
  }

  for (const u of updates) {
    const parsedPrice = parseNonNegativeNumber(u.price, 'price');
    const parsedWholesale = (u.wholesale_price !== undefined && u.wholesale_price !== null && u.wholesale_price !== '')
      ? parseNonNegativeNumber(u.wholesale_price, 'wholesale_price')
      : null;
    const parsedDistributor = (u.distributor_price !== undefined && u.distributor_price !== null && u.distributor_price !== '')
      ? parseNonNegativeNumber(u.distributor_price, 'distributor_price')
      : null;
    await db.query(
      `UPDATE products
       SET price=$1, wholesale_price=$2, distributor_price=$3, updated_at=NOW()
       WHERE id=$4`,
      [parsedPrice, parsedWholesale, parsedDistributor, u.id]
    );
  }
  res.json({ success: true, updatedCount: updates.length });
}));

// POST /api/products/import-stock
router.post('/import-stock', authMiddleware, adminOnly, asyncHandler(async (req, res) => {
  const { items } = req.body || {};
  if (!Array.isArray(items) || !items.length) {
    throw new AppError(400, 'INVALID_INPUT', 'No items provided.');
  }
  const targetBranch = getUserBranchId(req.user) || 1;

  for (const item of items) {
    const qty = parsePositiveNumber(item.stock_to_add, 'stock_to_add');
    await db.query(
      `INSERT INTO branch_stock (branch_id, product_id, stock) VALUES ($1, $2, $3)
       ON CONFLICT (branch_id, product_id) DO UPDATE SET stock = branch_stock.stock + $3`,
      [targetBranch, item.id, qty]
    );
    await db.query(`UPDATE products SET stock = stock + $1 WHERE id = $2`, [qty, item.id]);
  }

  res.json({ success: true, updatedCount: items.length });
}));

// POST /api/products/receive-external-stock (No prices, attaches Delivery Note PDF)
router.post('/receive-external-stock', authMiddleware, requireBranch, asyncHandler(async (req, res) => {
  const {
    supplier_name,
    branch_id,
    notes,
    delivery_note_filename,
    delivery_note_pdf_base64,
    items
  } = req.body || {};

  if (typeof supplier_name !== 'string' || !supplier_name.trim()) {
    throw new AppError(400, 'INVALID_INPUT', 'Supplier / manufacturer company name is required.');
  }
  if (!Array.isArray(items) || !items.length) {
    throw new AppError(400, 'INVALID_INPUT', 'Please add at least one product to receive.');
  }

  const targetBranch = req.user.role === 'admin'
    ? (branch_id !== undefined && branch_id !== null && branch_id !== ''
      ? parsePositiveInt(branch_id, 'branch_id')
      : (getUserBranchId(req.user) || 1))
    : req.userBranchId;

  const receiptId = randomUUID();
  const recordedItems = [];

  for (const item of items) {
    if (!item || typeof item.product_id !== 'string' || !item.product_id.trim()) {
      throw new AppError(400, 'INVALID_INPUT', 'Every item must have a valid product_id.');
    }
    const qty = parsePositiveNumber(item.quantity, 'quantity');

    const prodRes = await db.query('SELECT name FROM products WHERE id = $1', [item.product_id]);
    if (!prodRes.rows.length) continue;

    await db.query(
      `INSERT INTO branch_stock (branch_id, product_id, stock)
       VALUES ($1, $2, $3)
       ON CONFLICT (branch_id, product_id)
       DO UPDATE SET stock = branch_stock.stock + $3`,
      [targetBranch, item.product_id, qty]
    );
    await db.query(`UPDATE products SET stock = stock + $1 WHERE id = $2`, [qty, item.product_id]);

    recordedItems.push({
      product_id: item.product_id,
      product_name: prodRes.rows[0].name,
      quantity: qty
    });
  }

  await db.query(
    `INSERT INTO external_stock_receipts
       (id, supplier_name, branch_id, delivery_note_filename, delivery_note_pdf_base64, notes, items, received_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
    [
      receiptId,
      supplier_name.trim(),
      targetBranch,
      delivery_note_filename || null,
      delivery_note_pdf_base64 || null,
      notes || null,
      JSON.stringify(recordedItems),
      req.user.username
    ]
  );

  res.status(201).json({ success: true, id: receiptId, items: recordedItems });
}));

// GET /api/products/external-stock-receipts
router.get('/external-stock-receipts', authMiddleware, requireBranch, asyncHandler(async (req, res) => {
  const isAdmin = req.user.role === 'admin';
  const params = [];
  let whereClause = '';
  if (!isAdmin) {
    whereClause = 'WHERE branch_id = $1';
    params.push(req.userBranchId);
  }
  const result = await db.query(
    `SELECT id, supplier_name, branch_id, delivery_note_filename, notes, items, received_by, created_at
     FROM external_stock_receipts
     ${whereClause}
     ORDER BY created_at DESC
     LIMIT 100`,
    params
  );
  res.json(result.rows);
}));

module.exports = router;