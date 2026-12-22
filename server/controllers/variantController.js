const db = require('../db');
const { isPureVeg, getCostPriceStatus } = require('../utils/restaurantConfig');

const parseOptionalPlatformPrice = (val) => {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? parseFloat(n.toFixed(2)) : null;
};

const normalizeVariantType = (val) => (String(val || '').trim().toLowerCase() === 'size' ? 'size' : 'addon');

// ── Get all variants for an item ──────────────────────────────────────────────
const getVariants = (req, res) => {
  const { id } = req.params; // menu_item_id
  const variants = db.prepare(`
    SELECT * FROM menu_item_variants
    WHERE menu_item_id = ?
    ORDER BY CASE WHEN COALESCE(variant_type, 'addon') = 'size' THEN 0 ELSE 1 END, price ASC, id ASC
  `).all(id);
  res.json({ success: true, data: variants });
};

// ── Create variant ────────────────────────────────────────────────────────────
const createVariant = (req, res) => {
  const { id } = req.params; // menu_item_id
  const { name, price, cost_price, variant_type, swiggy_price, zomato_price } = req.body;
  if (!name || price === undefined || price === '') {
    return res.status(400).json({ success: false, message: 'name and price required' });
  }
  const vType = normalizeVariantType(variant_type);
  const info = db.prepare(
    'INSERT INTO menu_item_variants (menu_item_id, name, price, cost_price, variant_type, swiggy_price, zomato_price) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    String(name).trim(),
    parseFloat(price),
    parseFloat(cost_price) || 0,
    vType,
    parseOptionalPlatformPrice(swiggy_price),
    parseOptionalPlatformPrice(zomato_price)
  );
  if (req.io) {
    req.io.of('/customer').emit('menu:updated', { itemId: parseInt(id, 10) });
  }
  res.json({ success: true, data: { id: info.lastInsertRowid } });
};

// ── Update variant ────────────────────────────────────────────────────────────
const updateVariant = (req, res) => {
  const { variantId } = req.params;
  const { name, price, cost_price, variant_type, swiggy_price, zomato_price } = req.body;
  const vType = normalizeVariantType(variant_type);
  db.prepare(
    'UPDATE menu_item_variants SET name=?, price=?, cost_price=?, variant_type=?, swiggy_price=?, zomato_price=? WHERE id=?'
  ).run(
    String(name).trim(),
    parseFloat(price),
    parseFloat(cost_price) || 0,
    vType,
    parseOptionalPlatformPrice(swiggy_price),
    parseOptionalPlatformPrice(zomato_price),
    variantId
  );
  res.json({ success: true });
};

// ── Delete variant ────────────────────────────────────────────────────────────
const deleteVariant = (req, res) => {
  const { variantId } = req.params;
  db.prepare('DELETE FROM menu_item_variants WHERE id=?').run(variantId);
  res.json({ success: true });
};

// ── Get full menu with variants ───────────────────────────────────────────────
const getMenuWithVariants = (req, res) => {
  const pureVeg = isPureVeg(db);
  const items = pureVeg
    ? db.prepare('SELECT * FROM menu_items WHERE is_hidden = 0 AND is_veg = 1 ORDER BY category, name').all()
    : db.prepare('SELECT * FROM menu_items WHERE is_hidden = 0 ORDER BY category, name').all();
  const variants = db.prepare(`
    SELECT * FROM menu_item_variants
    ORDER BY CASE WHEN COALESCE(variant_type, 'addon') = 'size' THEN 0 ELSE 1 END, price ASC, id ASC
  `).all();

  // Attach variants to their parent items
  const variantMap = {};
  for (const v of variants) {
    if (!variantMap[v.menu_item_id]) variantMap[v.menu_item_id] = [];
    variantMap[v.menu_item_id].push(v);
  }

  const result = items.map(item => ({
    ...item,
    variants: variantMap[item.id] || []
  }));

  res.json({ success: true, data: result, pureVeg, costPriceStatus: getCostPriceStatus(db) });
};

module.exports = { getVariants, createVariant, updateVariant, deleteVariant, getMenuWithVariants };
