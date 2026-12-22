const db = require('../db');
const { isPureVeg, getCostPriceStatus } = require('../utils/restaurantConfig');

const parseOptionalPlatformPrice = (val) => {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? parseFloat(n.toFixed(2)) : null;
};

const normalizeVariantType = (val) => {
  const low = String(val || '').trim().toLowerCase();
  if (low === 'size') return 'size';
  if (low === 'prep' || low === 'preparation' || low === 'base' || low === 'crust') return 'prep';
  return 'addon';
};

const parseDefaultFlag = (val) =>
  val === true || val === 1 || String(val) === '1' || String(val || '').trim().toLowerCase() === 'true' ? 1 : 0;

const serializeSizePrices = (raw) => {
  if (!raw) return '{}';
  let obj = raw;
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw); } catch { return '{}'; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return '{}';
  const clean = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === '' || v === null || v === undefined) continue;
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) {
      clean[String(k)] = parseFloat(n.toFixed(2));
    }
  }
  return JSON.stringify(clean);
};

// ── Get all variants for an item ──────────────────────────────────────────────
const getVariants = (req, res) => {
  const { id } = req.params; // menu_item_id
  const variants = db.prepare(`
    SELECT * FROM menu_item_variants
    WHERE menu_item_id = ?
    ORDER BY
      CASE COALESCE(variant_type, 'addon') WHEN 'size' THEN 0 WHEN 'prep' THEN 1 ELSE 2 END,
      COALESCE(is_default, 0) DESC,
      price ASC,
      id ASC
  `).all(id);
  res.json({ success: true, data: variants });
};

// ── Create variant ────────────────────────────────────────────────────────────
const createVariant = (req, res) => {
  const { id } = req.params; // menu_item_id
  const { name, price, cost_price, variant_type, swiggy_price, zomato_price, is_default, size_prices } = req.body;
  const vType = normalizeVariantType(variant_type);
  if (!name || !String(name).trim() || (vType === 'size' && (price === undefined || price === ''))) {
    return res.status(400).json({ success: false, message: vType === 'size' ? 'name and price required' : 'name required' });
  }
  const effectivePrice = (price === undefined || price === null || price === '') ? 0 : (parseFloat(price) || 0);
  const effectiveCost = (cost_price === undefined || cost_price === null || cost_price === '') ? 0 : Math.max(0, parseFloat(cost_price) || 0);
  const isDef = vType === 'prep' ? parseDefaultFlag(is_default) : 0;
  const serializedSizePrices = vType === 'prep' ? serializeSizePrices(size_prices) : '{}';

  let insertedId;
  db.transaction(() => {
    if (isDef === 1) {
      db.prepare("UPDATE menu_item_variants SET is_default = 0 WHERE menu_item_id = ? AND COALESCE(variant_type, 'addon') = 'prep'").run(id);
    }
    const info = db.prepare(
      'INSERT INTO menu_item_variants (menu_item_id, name, price, cost_price, variant_type, swiggy_price, zomato_price, is_default, size_prices) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      id,
      String(name).trim(),
      effectivePrice,
      effectiveCost,
      vType,
      parseOptionalPlatformPrice(swiggy_price),
      parseOptionalPlatformPrice(zomato_price),
      isDef,
      serializedSizePrices
    );
    insertedId = info.lastInsertRowid;
  })();

  if (req.io) {
    req.io.of('/customer').emit('menu:updated', { itemId: parseInt(id, 10) });
  }
  res.json({ success: true, data: { id: insertedId } });
};

// ── Update variant ────────────────────────────────────────────────────────────
const updateVariant = (req, res) => {
  const { id, variantId } = req.params;
  const existing = db.prepare('SELECT * FROM menu_item_variants WHERE id = ?').get(variantId);
  if (!existing) {
    return res.status(404).json({ success: false, message: 'Variant not found' });
  }

  const { name, price, cost_price, variant_type, swiggy_price, zomato_price, is_default, size_prices } = req.body;
  const vType = variant_type !== undefined ? normalizeVariantType(variant_type) : normalizeVariantType(existing.variant_type);
  const nextName = name !== undefined ? String(name).trim() : existing.name;
  const nextPrice = price !== undefined ? ((price === '' || price === null) ? 0 : (parseFloat(price) || 0)) : existing.price;
  const nextCost = cost_price !== undefined ? ((cost_price === '' || cost_price === null) ? 0 : Math.max(0, parseFloat(cost_price) || 0)) : existing.cost_price;
  const nextSwiggy = swiggy_price !== undefined ? parseOptionalPlatformPrice(swiggy_price) : existing.swiggy_price;
  const nextZomato = zomato_price !== undefined ? parseOptionalPlatformPrice(zomato_price) : existing.zomato_price;
  const nextDef = vType === 'prep'
    ? (is_default !== undefined ? parseDefaultFlag(is_default) : (existing.is_default ? 1 : 0))
    : 0;
  const nextSizePrices = vType === 'prep'
    ? (size_prices !== undefined ? serializeSizePrices(size_prices) : (existing.size_prices || '{}'))
    : '{}';
  const itemId = id || existing.menu_item_id;

  db.transaction(() => {
    if (nextDef === 1 && vType === 'prep') {
      db.prepare("UPDATE menu_item_variants SET is_default = 0 WHERE menu_item_id = ? AND COALESCE(variant_type, 'addon') = 'prep'").run(itemId);
    }
    db.prepare(
      'UPDATE menu_item_variants SET name=?, price=?, cost_price=?, variant_type=?, swiggy_price=?, zomato_price=?, is_default=?, size_prices=? WHERE id=?'
    ).run(
      nextName,
      nextPrice,
      nextCost,
      vType,
      nextSwiggy,
      nextZomato,
      nextDef,
      nextSizePrices,
      variantId
    );
  })();

  if (req.io) {
    req.io.of('/customer').emit('menu:updated', { itemId: parseInt(itemId, 10) });
  }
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
    ORDER BY
      CASE COALESCE(variant_type, 'addon') WHEN 'size' THEN 0 WHEN 'prep' THEN 1 ELSE 2 END,
      COALESCE(is_default, 0) DESC,
      price ASC,
      id ASC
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
