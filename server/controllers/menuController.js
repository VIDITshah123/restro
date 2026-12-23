const db = require('../db');
const { isPureVeg, checkQuota, getLicenseConfig, getUsageCounts, getCostPriceStatus } = require('../utils/restaurantConfig');

const emitCostStatus = (req) => {
  if (req.io) {
    req.io.of('/admin').emit('menu:costStatusUpdated', getCostPriceStatus(db));
  }
};

const parseBoolFlag = (val, fallback = 0) => {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number') return val ? 1 : 0;
  const s = String(val).trim().toLowerCase();
  if (['1', 'true', 'yes', 'y', 'spicy', 'hot', 'chef', 'special'].includes(s)) return 1;
  if (['0', 'false', 'no', 'n', 'mild', 'not spicy', 'non-spicy'].includes(s)) return 0;
  return fallback;
};

const parseIsSpicy = parseBoolFlag;

const getMenu = (req, res) => {
  const pureVeg = isPureVeg(db);
  const items = pureVeg
    ? db.prepare('SELECT * FROM menu_items WHERE is_hidden = 0 AND is_veg = 1').all()
    : db.prepare('SELECT * FROM menu_items WHERE is_hidden = 0').all();
  res.json({ success: true, data: items, pureVeg, costPriceStatus: getCostPriceStatus(db) });
};

const getCategories = (req, res) => {
  const pureVeg = isPureVeg(db);
  const vegClause = pureVeg ? 'AND m.is_veg = 1' : '';
  const categories = db.prepare(`
    SELECT DISTINCT m.category as name, COALESCE(c.sort_order, 999) as sort_order 
    FROM menu_items m 
    LEFT JOIN categories c ON m.category = c.name 
    WHERE m.is_hidden = 0 ${vegClause}
    ORDER BY sort_order ASC, m.category ASC
  `).all().map(r => r.name);
  res.json({ success: true, data: categories });
};

const getCategoryStations = (req, res) => {
  const pureVeg = isPureVeg(db);
  const vegClause = pureVeg ? 'AND m.is_veg = 1' : '';
  const rows = db.prepare(`
    SELECT DISTINCT m.category as name,
           COALESCE(c.sort_order, 999) as sort_order,
           COALESCE(c.station, 'Main Kitchen') as station
    FROM menu_items m
    LEFT JOIN categories c ON m.category = c.name
    WHERE m.is_hidden = 0 ${vegClause}
    ORDER BY sort_order ASC, m.category ASC
  `).all();
  res.json({ success: true, data: rows });
};

const updateCategoryStations = (req, res) => {
  const { mappings } = req.body; // [{ name, station }]
  if (!Array.isArray(mappings)) {
    return res.status(400).json({ success: false, message: 'mappings array is required.' });
  }
  const stmt = db.prepare(`
    INSERT INTO categories (name, station)
    VALUES (?, ?)
    ON CONFLICT(name) DO UPDATE SET station = excluded.station
  `);
  db.transaction(() => {
    for (const m of mappings) {
      if (m.name && m.station) {
        stmt.run(m.name.trim(), m.station.trim());
      }
    }
  })();
  res.json({ success: true, message: 'Category station routing updated.' });
};

const updateCategoryOrder = (req, res) => {
  const { categories } = req.body;
  const insert = db.prepare(`
    INSERT INTO categories (name, sort_order) 
    VALUES (?, ?)
    ON CONFLICT(name) DO UPDATE SET sort_order=excluded.sort_order
  `);
  
  db.transaction(() => {
    categories.forEach((name, index) => {
      insert.run(name, index);
    });
  })();
  
  res.json({ success: true });
};

const parseOptionalPrice = (val) => {
  if (val === undefined || val === null || val === '') return null;
  const n = parseFloat(val);
  return Number.isFinite(n) && n > 0 ? parseFloat(n.toFixed(2)) : null;
};

const createMenuItem = (req, res) => {
  const {
    name, description, price, cost_price, swiggy_price, zomato_price,
    category, image_url, is_veg, is_spicy, is_chef_special, tags, is_available, station = ''
  } = req.body;
  const quota = checkQuota(db, {
    limitField: 'maxMenuItems',
    usageField: 'menuItems',
    label: 'Menu Dishes'
  });
  if (!quota.allowed) {
    return res.status(403).json({
      success: false,
      code: 'QUOTA_EXCEEDED',
      message: quota.message,
      quota
    });
  }
  const pureVeg = isPureVeg(db);
  const effectiveIsVeg = pureVeg ? 1 : (is_veg !== undefined ? is_veg : 1);
  const effectiveIsSpicy = parseIsSpicy(is_spicy, 0);
  const effectiveIsChefSpecial = parseBoolFlag(is_chef_special, 0);
  const parsedSellPrice = (price === undefined || price === null || price === '') ? 0 : Math.max(0, parseFloat(price) || 0);
  const serializedTags = typeof tags === 'string' ? tags : JSON.stringify(tags || []);
  const insert = db.prepare(`
    INSERT INTO menu_items (name, description, price, cost_price, swiggy_price, zomato_price, category, image_url, is_veg, is_spicy, is_chef_special, tags, is_available, station)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const info = insert.run(
    name,
    description,
    parsedSellPrice,
    Math.max(0, parseFloat(cost_price) || 0),
    parseOptionalPrice(swiggy_price),
    parseOptionalPrice(zomato_price),
    category,
    image_url,
    effectiveIsVeg,
    effectiveIsSpicy,
    effectiveIsChefSpecial,
    serializedTags,
    is_available !== undefined ? is_available : 1,
    station || ''
  );
  emitCostStatus(req);
  if (req.io) req.io.of('/customer').emit('menu:updated', { itemId: info.lastInsertRowid });
  res.json({ success: true, data: { id: info.lastInsertRowid }, costPriceStatus: getCostPriceStatus(db) });
};

const updateMenuItem = (req, res) => {
  const { id } = req.params;
  const {
    name, description, price, cost_price, swiggy_price, zomato_price,
    category, image_url, is_veg, is_spicy, is_chef_special, tags, is_available, station
  } = req.body;
  const pureVeg = isPureVeg(db);
  const existing = db.prepare('SELECT station, is_veg, is_spicy, is_chef_special, swiggy_price, zomato_price FROM menu_items WHERE id = ?').get(id);
  const nextStation = station !== undefined ? station : (existing?.station || '');
  const effectiveIsVeg = pureVeg ? 1 : (is_veg !== undefined ? is_veg : (existing?.is_veg ?? 1));
  const effectiveIsSpicy = is_spicy !== undefined ? parseIsSpicy(is_spicy, existing?.is_spicy ?? 0) : (existing?.is_spicy ?? 0);
  const effectiveIsChefSpecial = is_chef_special !== undefined ? parseBoolFlag(is_chef_special, existing?.is_chef_special ?? 0) : (existing?.is_chef_special ?? 0);
  const serializedTags = typeof tags === 'string' ? tags : JSON.stringify(tags || []);
  const parsedSellPrice = (price === undefined || price === null || price === '') ? 0 : Math.max(0, parseFloat(price) || 0);
  const parsedCost = Math.max(0, parseFloat(cost_price) || 0);
  const nextSwiggy = swiggy_price !== undefined ? parseOptionalPrice(swiggy_price) : (existing?.swiggy_price ?? null);
  const nextZomato = zomato_price !== undefined ? parseOptionalPrice(zomato_price) : (existing?.zomato_price ?? null);
  const update = db.prepare(`
    UPDATE menu_items 
    SET name=?, description=?, price=?, cost_price=?, swiggy_price=?, zomato_price=?, category=?, image_url=?, is_veg=?, is_spicy=?, is_chef_special=?, tags=?, is_available=?, station=?, updated_at=datetime('now')
    WHERE id=?
  `);
  update.run(name, description, parsedSellPrice, parsedCost, nextSwiggy, nextZomato, category, image_url, effectiveIsVeg, effectiveIsSpicy, effectiveIsChefSpecial, serializedTags, is_available, nextStation, id);
  emitCostStatus(req);
  if (req.io) req.io.of('/customer').emit('menu:updated', { itemId: parseInt(id, 10) });
  res.json({ success: true, costPriceStatus: getCostPriceStatus(db) });
};

const deleteMenuItem = (req, res) => {
  const { id } = req.params;
  try {
    // Try to physically delete first
    db.prepare('DELETE FROM menu_items WHERE id=?').run(id);
  } catch (err) {
    // If it fails due to constraint (e.g., ordered before), soft delete
    db.prepare("UPDATE menu_items SET is_hidden = 1, updated_at=datetime('now') WHERE id=?").run(id);
  }
  emitCostStatus(req);
  res.json({ success: true, costPriceStatus: getCostPriceStatus(db) });
};

const toggleAvailability = (req, res) => {
  const { id } = req.params;
  const { is_available } = req.body;
  db.prepare("UPDATE menu_items SET is_available=?, updated_at=datetime('now') WHERE id=?").run(is_available, id);
  
  // Emitting to socket will be handled in the route or imported io
  if (req.io) {
    req.io.of('/customer').emit('menu:updated', { itemId: parseInt(id), isAvailable: is_available });
  }

  res.json({ success: true });
};

const bulkImportMenu = (req, res) => {
  const { items } = req.body;
  if (!Array.isArray(items)) {
    return res.status(400).json({ success: false, message: 'items array is required' });
  }
  const pureVeg = isPureVeg(db);
  const maxMenuItems = getLicenseConfig(db).limits.maxMenuItems;
  let remainingSlots = maxMenuItems !== null
    ? Math.max(0, maxMenuItems - (getUsageCounts(db).menuItems || 0))
    : Infinity;

  const insertItem = db.prepare(`
    INSERT INTO menu_items (name, description, price, cost_price, swiggy_price, zomato_price, category, is_veg, is_spicy, is_chef_special, tags, is_available)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updateItem = db.prepare(`
    UPDATE menu_items
    SET description = ?, price = ?, cost_price = ?, swiggy_price = ?, zomato_price = ?,
        category = ?, is_veg = ?, is_spicy = ?, is_chef_special = ?, tags = ?, is_available = ?, updated_at = datetime('now')
    WHERE id = ?
  `);
  const checkItem = db.prepare(`
    SELECT id, cost_price, swiggy_price, zomato_price, is_available, is_spicy, is_chef_special
    FROM menu_items
    WHERE name COLLATE NOCASE = ? AND category COLLATE NOCASE = ? AND is_hidden = 0
  `);

  const insertVariant = db.prepare(`
    INSERT INTO menu_item_variants (menu_item_id, name, variant_type, price, swiggy_price, zomato_price, cost_price, is_default)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updateVariant = db.prepare(`
    UPDATE menu_item_variants
    SET variant_type = ?, price = ?, swiggy_price = ?, zomato_price = ?, cost_price = ?, is_default = ?
    WHERE id = ?
  `);
  const checkVariant = db.prepare(`
    SELECT id FROM menu_item_variants
    WHERE menu_item_id = ? AND name COLLATE NOCASE = ? AND COALESCE(variant_type, 'addon') = ?
  `);

  const results = { imported: 0, updated: 0, skipped: 0, errors: [] };

  db.transaction(() => {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      try {
        const cleanName = String(item.name || '').trim();
        const cleanCategory = String(item.category || '').trim();
        const hasSizesInImport = Array.isArray(item.variants) && item.variants.some((v) => String(v?.variant_type || '').toLowerCase() === 'size');
        const rawPriceVal = item.price === undefined || item.price === null || item.price === '' ? (hasSizesInImport ? 0 : NaN) : parseFloat(item.price);
        if (!cleanName || !Number.isFinite(rawPriceVal) || !cleanCategory) {
          results.errors.push(`Row ${i + 2}: Missing required fields (Name, StorePrice, Category)`);
          continue;
        }
        const parsedPrice = Math.max(0, rawPriceVal);

        const rawIsVeg = item.is_veg;
        const normalizedVegStr = rawIsVeg !== undefined && rawIsVeg !== null ? String(rawIsVeg).trim().toLowerCase() : '';
        const isExplicitNonVeg =
          normalizedVegStr === '0' ||
          normalizedVegStr === 'false' ||
          normalizedVegStr === 'no' ||
          normalizedVegStr === 'non-veg' ||
          normalizedVegStr === 'nonveg';

        if (pureVeg && isExplicitNonVeg) {
          results.errors.push(`Row ${i + 2} (${cleanName}): Non-veg items cannot be imported while Pure Veg mode is enabled.`);
          continue;
        }

        const effectiveIsVeg = pureVeg ? 1 : (normalizedVegStr !== '' ? (isExplicitNonVeg ? 0 : 1) : 1);

        const effectiveIsSpicy = item.is_spicy !== undefined && item.is_spicy !== ''
          ? parseIsSpicy(item.is_spicy, 0)
          : null;
        const effectiveIsChefSpecial = item.is_chef_special !== undefined && item.is_chef_special !== ''
          ? parseBoolFlag(item.is_chef_special, 0)
          : null;

        const rawAvail = item.is_available;
        const availStr = rawAvail !== undefined && rawAvail !== null ? String(rawAvail).trim().toLowerCase() : '';
        const effectiveAvail = availStr === ''
          ? null
          : ((availStr === '0' || availStr === 'false' || availStr === 'no') ? 0 : 1);

        const parsedCost = item.cost_price !== undefined && item.cost_price !== '' && Number.isFinite(Number(item.cost_price))
          ? Math.max(0, parseFloat(item.cost_price))
          : null;
        const nextSwiggy = item.swiggy_price !== undefined ? parseOptionalPrice(item.swiggy_price) : undefined;
        const nextZomato = item.zomato_price !== undefined ? parseOptionalPrice(item.zomato_price) : undefined;
        const serializedTags = typeof item.tags === 'string' ? item.tags : JSON.stringify(item.tags || []);

        const existing = checkItem.get(cleanName, cleanCategory);
        let itemId;
        if (existing) {
          itemId = existing.id;
          updateItem.run(
            item.description !== undefined ? String(item.description || '') : '',
            parsedPrice,
            parsedCost !== null ? parsedCost : (existing.cost_price || 0),
            nextSwiggy !== undefined ? nextSwiggy : (existing.swiggy_price ?? null),
            nextZomato !== undefined ? nextZomato : (existing.zomato_price ?? null),
            cleanCategory,
            effectiveIsVeg,
            effectiveIsSpicy !== null ? effectiveIsSpicy : (existing.is_spicy ?? 0),
            effectiveIsChefSpecial !== null ? effectiveIsChefSpecial : (existing.is_chef_special ?? 0),
            serializedTags,
            effectiveAvail !== null ? effectiveAvail : (existing.is_available ?? 1),
            itemId
          );
          results.updated++;
        } else {
          if (remainingSlots <= 0) {
            results.errors.push(`Row ${i + 2} (${cleanName}): Menu item quota limit (${maxMenuItems}) reached. Contact Super Admin.`);
            continue;
          }
          const info = insertItem.run(
            cleanName,
            String(item.description || ''),
            parsedPrice,
            parsedCost !== null ? parsedCost : 0,
            nextSwiggy !== undefined ? nextSwiggy : null,
            nextZomato !== undefined ? nextZomato : null,
            cleanCategory,
            effectiveIsVeg,
            effectiveIsSpicy !== null ? effectiveIsSpicy : 0,
            effectiveIsChefSpecial !== null ? effectiveIsChefSpecial : 0,
            serializedTags,
            effectiveAvail !== null ? effectiveAvail : 1
          );
          itemId = info.lastInsertRowid;
          results.imported++;
          remainingSlots--;
        }

        if (item.variants && Array.isArray(item.variants)) {
          const hasDefaultPrep = item.variants.some(
            (v) => String(v.variant_type || '').toLowerCase() === 'prep' && Number(v.is_default) === 1
          );
          if (hasDefaultPrep) {
            db.prepare("UPDATE menu_item_variants SET is_default = 0 WHERE menu_item_id = ? AND COALESCE(variant_type, 'addon') = 'prep'").run(itemId);
          }
          for (const v of item.variants) {
            const vName = String(v.name || '').trim();
            const rawType = String(v.variant_type || 'addon').trim().toLowerCase();
            const vType = rawType === 'size' ? 'size' : (rawType === 'prep' ? 'prep' : 'addon');
            const vPrice = (v.price === undefined || v.price === '' || v.price === null)
              ? (vType === 'prep' ? 0 : NaN)
              : parseFloat(v.price);
            if (!vName || !Number.isFinite(vPrice)) continue;
            const vSwiggy = parseOptionalPrice(v.swiggy_price);
            const vZomato = parseOptionalPrice(v.zomato_price);
            const vCost = Math.max(0, parseFloat(v.cost_price) || 0);
            const vDef = vType === 'prep' && (v.is_default === 1 || v.is_default === true) ? 1 : 0;

            const existingVar = checkVariant.get(itemId, vName, vType);
            if (existingVar) {
              updateVariant.run(vType, vPrice, vSwiggy, vZomato, vCost, vDef, existingVar.id);
            } else {
              insertVariant.run(itemId, vName, vType, vPrice, vSwiggy, vZomato, vCost, vDef);
            }
          }
        }
      } catch (err) {
        results.errors.push(`Row ${i + 2} (${item.name || 'Unknown'}): ${err.message}`);
      }
    }
  })();

  emitCostStatus(req);
  if (req.io) req.io.of('/customer').emit('menu:updated', { bulk: true });
  res.json({ success: true, data: results, costPriceStatus: getCostPriceStatus(db) });
};

const getPendingCostItems = (req, res) => {
  try {
    res.json({ success: true, data: getCostPriceStatus(db, { includeItems: true }) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

const bulkUpdateCostPrices = (req, res) => {
  const { updates } = req.body || {};
  if (!Array.isArray(updates) || updates.length === 0) {
    return res.status(400).json({ success: false, message: 'Provide at least one item cost price update.' });
  }

  try {
    const stmt = db.prepare("UPDATE menu_items SET cost_price = ?, updated_at = datetime('now') WHERE id = ? AND is_hidden = 0");
    let updatedCount = 0;

    db.transaction(() => {
      for (const entry of updates) {
        const id = parseInt(entry?.id, 10);
        const cost = Number(entry?.cost_price);
        if (!id || !Number.isFinite(cost) || cost <= 0) {
          throw new Error('Every saved cost price must be greater than 0.');
        }
        const info = stmt.run(parseFloat(cost.toFixed(2)), id);
        if (info.changes > 0) updatedCount += 1;
      }
    })();

    const status = getCostPriceStatus(db, { includeItems: true });
    emitCostStatus(req);
    res.json({
      success: true,
      updatedCount,
      data: status,
      message: status.reportsUnlocked
        ? 'All pending cost prices saved! Revenue & profit reports are now unlocked.'
        : `Updated ${updatedCount} item(s). ${status.pendingCount} pending item(s) remaining.`
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message || 'Failed to update cost prices.' });
  }
};

module.exports = {
  getMenu,
  getCategories,
  getCategoryStations,
  updateCategoryStations,
  updateCategoryOrder,
  createMenuItem,
  updateMenuItem,
  deleteMenuItem,
  toggleAvailability,
  bulkImportMenu,
  getPendingCostItems,
  bulkUpdateCostPrices,
};
