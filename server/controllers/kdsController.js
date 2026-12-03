const db = require('../db');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config/security');
const { isPureVeg, checkQuota, getLicenseConfig } = require('../utils/restaurantConfig');

const toSlug = (text) =>
  String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `kds-${Date.now()}`;

const ALLOWED_COLORS = new Set(['amber', 'cyan', 'emerald', 'purple', 'orange', 'rose', 'blue']);

const sanitizeColor = (color) => (ALLOWED_COLORS.has(color) ? color : 'amber');

const validatePin = (pin) => {
  const clean = String(pin ?? '').trim();
  if (!/^\d{4,6}$/.test(clean)) {
    return null;
  }
  return clean;
};

const checkDuplicatePin = async (cleanPin, excludeId = null) => {
  const rows = excludeId
    ? db.prepare('SELECT id, name, pin_hash FROM kds_stations WHERE id != ?').all(excludeId)
    : db.prepare('SELECT id, name, pin_hash FROM kds_stations').all();
  for (const row of rows) {
    if (await bcrypt.compare(cleanPin, row.pin_hash)) {
      return row;
    }
  }
  return null;
};

const enrichKotsWithItems = (kots) => {
  const itemIdsStmt = db.prepare('SELECT order_item_id FROM kot_items WHERE kot_id = ?');
  for (const kot of kots) {
    const kotItemIds = itemIdsStmt.all(kot.id).map((r) => r.order_item_id);
    if (kotItemIds.length > 0) {
      const ph = kotItemIds.map(() => '?').join(',');
      kot.items = db.prepare(`
        SELECT oi.id, oi.quantity, oi.special_notes, oi.is_cancelled, m.name, m.is_veg, m.category
        FROM order_items oi
        JOIN menu_items m ON oi.menu_item_id = m.id
        WHERE oi.id IN (${ph})
      `).all(...kotItemIds);
    } else {
      kot.items = db.prepare(`
        SELECT oi.id, oi.quantity, oi.special_notes, oi.is_cancelled, m.name, m.is_veg, m.category
        FROM order_items oi
        JOIN menu_items m ON oi.menu_item_id = m.id
        WHERE oi.order_id = ?
      `).all(kot.order_id);
    }
  }
  return kots;
};

// ── Admin Middleware / Scoped KDS Middleware ─────────────────────────────────
const kdsAuth = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'KDS PIN verification required.' });
  }
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const { slug } = req.params;
    if (decoded.role === 'admin' || decoded.role === 'manager') {
      req.kdsUser = decoded;
      return next();
    }
    if (decoded.type === 'kds' && (!slug || decoded.kdsSlug === slug)) {
      req.kdsUser = decoded;
      return next();
    }
    return res.status(403).json({ success: false, message: 'Token does not grant access to this KDS display.' });
  } catch {
    return res.status(401).json({ success: false, message: 'Invalid or expired KDS session.' });
  }
};

// ── Admin Endpoints ──────────────────────────────────────────────────────────
const listKdsStations = (req, res) => {
  try {
    const stations = db.prepare(`
      SELECT id, name, slug, description, color, is_active, pin_updated_at, created_at, updated_at
      FROM kds_stations
      ORDER BY id ASC
    `).all();

    const fallbackDefaultRow = db.prepare('SELECT name FROM kds_stations WHERE is_active = 1 ORDER BY id ASC LIMIT 1').get();
    const defaultStationName = stations.some((s) => s.name === 'Main Kitchen')
      ? 'Main Kitchen'
      : (fallbackDefaultRow?.name || 'Main Kitchen');

    const pureVeg = isPureVeg(db);
    const vegClause = pureVeg ? 'AND m.is_veg = 1' : '';

    const menuItems = db.prepare(`
      SELECT m.id, m.name, m.category, m.is_veg, m.is_available,
             COALESCE(NULLIF(TRIM(m.station), ''), NULLIF(TRIM(c.station), ''), ?) AS effective_station,
             TRIM(COALESCE(m.station, '')) AS item_station
      FROM menu_items m
      LEFT JOIN categories c ON LOWER(c.name) = LOWER(m.category)
      WHERE m.is_hidden = 0 ${vegClause}
      ORDER BY m.category ASC, m.name ASC
    `).all(defaultStationName);

    const kotCounts = db.prepare(`
      SELECT COALESCE(NULLIF(TRIM(k.station), ''), ?) AS station, COUNT(*) AS cnt
      FROM kot k
      JOIN orders o ON k.order_id = o.id
      WHERE k.status != 'served' AND o.is_hidden = 0
      GROUP BY COALESCE(NULLIF(TRIM(k.station), ''), ?)
    `).all(defaultStationName, defaultStationName);
    const countMap = new Map(kotCounts.map((r) => [r.station, r.cnt]));

    const configuredNames = new Set(stations.map((s) => s.name));
    const unlinkedStations = Array.from(
      new Set(
        menuItems
          .map((m) => m.effective_station)
          .filter((st) => st && !configuredNames.has(st))
      )
    );

    const enriched = stations.map((st) => {
      const assignedDishes = menuItems.filter((m) => m.effective_station === st.name);
      return {
        ...st,
        dishCount: assignedDishes.length,
        dishIds: assignedDishes.map((d) => d.id),
        activeKotCount: countMap.get(st.name) || 0,
      };
    });

    res.json({
      success: true,
      data: enriched,
      menuItems,
      unlinkedStations,
    });
  } catch (err) {
    console.error('listKdsStations error:', err);
    res.status(500).json({ success: false, message: 'Failed to load KDS displays.' });
  }
};

const getStationsList = (req, res) => {
  try {
    const activeKds = db
      .prepare('SELECT name FROM kds_stations WHERE is_active = 1 ORDER BY id ASC')
      .all()
      .map((r) => r.name);

    if (activeKds.length > 0) {
      return res.json({ success: true, data: activeKds });
    }

    // Only fall back to existing KOT/item stations if Admin hasn't created any KDS yet
    const kotStations = db
      .prepare("SELECT DISTINCT TRIM(station) as name FROM kot WHERE COALESCE(TRIM(station), '') != ''")
      .all()
      .map((r) => r.name);
    const merged = Array.from(new Set(['Main Kitchen', ...kotStations]));
    res.json({ success: true, data: merged });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

const resetLegacyStations = (req, res) => {
  try {
    const configured = db.prepare('SELECT name FROM kds_stations WHERE is_active = 1').all().map((r) => r.name);
    const configuredSet = new Set(configured);

    let clearedDishes = 0;
    let clearedCats = 0;
    db.transaction(() => {
      const items = db.prepare("SELECT id, station FROM menu_items WHERE COALESCE(TRIM(station), '') != ''").all();
      const clearItem = db.prepare("UPDATE menu_items SET station = '', updated_at = datetime('now') WHERE id = ?");
      for (const it of items) {
        if (!configuredSet.has(it.station.trim())) {
          clearItem.run(it.id);
          clearedDishes += 1;
        }
      }

      const cats = db.prepare("SELECT id, station FROM categories WHERE COALESCE(TRIM(station), '') != ''").all();
      const clearCat = db.prepare("UPDATE categories SET station = '' WHERE id = ?");
      for (const c of cats) {
        if (!configuredSet.has(c.station.trim())) {
          clearCat.run(c.id);
          clearedCats += 1;
        }
      }
    })();

    res.json({
      success: true,
      clearedDishes,
      clearedCats,
      message: 'Unlinked legacy station assignments cleared cleanly.'
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to reset legacy stations.' });
  }
};

const createKdsStation = async (req, res) => {
  try {
    const { name, description = '', pin, color = 'amber', dishIds = [] } = req.body;
    const cleanName = String(name || '').trim();
    if (!cleanName) {
      return res.status(400).json({ success: false, message: 'KDS name is required.' });
    }

    const cleanPin = validatePin(pin);
    if (!cleanPin) {
      return res.status(400).json({ success: false, message: 'A 4 to 6 digit numeric PIN is required.' });
    }

    const existingName = db.prepare('SELECT id FROM kds_stations WHERE LOWER(name) = LOWER(?)').get(cleanName);
    if (existingName) {
      return res.status(409).json({ success: false, message: `A KDS named "${cleanName}" already exists.` });
    }

    const quota = checkQuota(db, {
      limitField: 'maxKds',
      usageField: 'kds',
      label: 'KDS Displays'
    });
    if (!quota.allowed) {
      return res.status(403).json({
        success: false,
        code: 'QUOTA_EXCEEDED',
        message: quota.message,
        quota
      });
    }

    let slug = toSlug(cleanName);
    const existingSlug = db.prepare('SELECT id FROM kds_stations WHERE slug = ?').get(slug);
    if (existingSlug) {
      slug = `${slug}-${Date.now().toString().slice(-4)}`;
    }

    const dupPin = await checkDuplicatePin(cleanPin);
    if (dupPin) {
      return res.status(409).json({
        success: false,
        message: `That PIN is already assigned to "${dupPin.name}". Please choose a unique PIN for each KDS.`
      });
    }

    const pinHash = await bcrypt.hash(cleanPin, 10);
    const safeColor = sanitizeColor(color);
    const cleanDesc = String(description || '').trim();

    let createdId = null;
    db.transaction(() => {
      const info = db.prepare(`
        INSERT INTO kds_stations (name, slug, description, pin_hash, color)
        VALUES (?, ?, ?, ?, ?)
      `).run(cleanName, slug, cleanDesc, pinHash, safeColor);
      createdId = info.lastInsertRowid;

      if (Array.isArray(dishIds) && dishIds.length > 0) {
        const updateDish = db.prepare('UPDATE menu_items SET station = ?, updated_at = datetime(\'now\') WHERE id = ?');
        for (const id of dishIds) {
          updateDish.run(cleanName, parseInt(id, 10));
        }
      }
    })();

    const created = db.prepare('SELECT id, name, slug, description, color, is_active, pin_updated_at, created_at FROM kds_stations WHERE id = ?').get(createdId);
    res.status(201).json({ success: true, data: created, message: `KDS "${cleanName}" created.` });
  } catch (err) {
    console.error('createKdsStation error:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to create KDS station.' });
  }
};

const updateKdsStation = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM kds_stations WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'KDS station not found.' });
    }

    const { name, description, pin, color, is_active, dishIds } = req.body;
    const nextName = name !== undefined ? String(name).trim() : existing.name;
    if (!nextName) {
      return res.status(400).json({ success: false, message: 'KDS name cannot be empty.' });
    }

    if (nextName.toLowerCase() !== existing.name.toLowerCase()) {
      const dupName = db.prepare('SELECT id FROM kds_stations WHERE LOWER(name) = LOWER(?) AND id != ?').get(nextName, id);
      if (dupName) {
        return res.status(409).json({ success: false, message: `Another KDS named "${nextName}" already exists.` });
      }
    }

    let nextSlug = existing.slug;
    if (nextName !== existing.name) {
      const candidate = toSlug(nextName);
      const conflict = db.prepare('SELECT id FROM kds_stations WHERE slug = ? AND id != ?').get(candidate, id);
      nextSlug = conflict ? `${candidate}-${id}` : candidate;
    }

    let nextPinHash = existing.pin_hash;
    let pinChanged = false;
    if (pin !== undefined && String(pin).trim() !== '') {
      const cleanPin = validatePin(pin);
      if (!cleanPin) {
        return res.status(400).json({ success: false, message: 'PIN must be 4 to 6 numeric digits.' });
      }
      const dupPin = await checkDuplicatePin(cleanPin, id);
      if (dupPin) {
        return res.status(409).json({
          success: false,
          message: `That PIN is already assigned to "${dupPin.name}". Choose a unique PIN.`
        });
      }
      nextPinHash = await bcrypt.hash(cleanPin, 10);
      pinChanged = true;
    }

    const nextDesc = description !== undefined ? String(description).trim() : existing.description;
    const nextColor = color !== undefined ? sanitizeColor(color) : existing.color;
    const nextActive = is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active;

    db.transaction(() => {
      db.prepare(`
        UPDATE kds_stations
        SET name = ?, slug = ?, description = ?, pin_hash = ?, color = ?, is_active = ?,
            pin_updated_at = CASE WHEN ? THEN datetime('now') ELSE pin_updated_at END,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(nextName, nextSlug, nextDesc, nextPinHash, nextColor, nextActive, pinChanged ? 1 : 0, id);

      if (nextName !== existing.name) {
        db.prepare('UPDATE menu_items SET station = ? WHERE station = ?').run(nextName, existing.name);
        db.prepare('UPDATE categories SET station = ? WHERE station = ?').run(nextName, existing.name);
        db.prepare("UPDATE kot SET station = ? WHERE station = ? AND status != 'served'").run(nextName, existing.name);
      }

      if (Array.isArray(dishIds)) {
        const targetIdSet = new Set(dishIds.map((d) => parseInt(d, 10)));
        const pureVeg = isPureVeg(db);
        // Clear item-level overrides that used to point to this KDS if unchecked (preserve hidden non-veg items in Pure Veg mode)
        const prevItems = pureVeg
          ? db.prepare('SELECT id FROM menu_items WHERE station = ? AND is_veg = 1').all(nextName)
          : db.prepare('SELECT id FROM menu_items WHERE station = ?').all(nextName);
        const clearStmt = db.prepare("UPDATE menu_items SET station = '', updated_at = datetime('now') WHERE id = ?");
        for (const item of prevItems) {
          if (!targetIdSet.has(item.id)) {
            clearStmt.run(item.id);
          }
        }
        // Assign checked dishes directly to this KDS station
        const assignStmt = db.prepare("UPDATE menu_items SET station = ?, updated_at = datetime('now') WHERE id = ?");
        for (const targetId of targetIdSet) {
          assignStmt.run(nextName, targetId);
        }
      }
    })();

    const updated = db.prepare('SELECT id, name, slug, description, color, is_active, pin_updated_at, updated_at FROM kds_stations WHERE id = ?').get(id);
    res.json({ success: true, data: updated, message: `KDS "${nextName}" updated.` });
  } catch (err) {
    console.error('updateKdsStation error:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to update KDS.' });
  }
};

const deleteKdsStation = (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM kds_stations WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'KDS station not found.' });
    }

    db.transaction(() => {
      db.prepare("UPDATE menu_items SET station = '' WHERE station = ?").run(existing.name);
      db.prepare("UPDATE categories SET station = '' WHERE station = ?").run(existing.name);
      db.prepare('DELETE FROM kds_stations WHERE id = ?').run(id);
    })();

    res.json({ success: true, message: `KDS "${existing.name}" deleted.` });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to delete KDS.' });
  }
};

// ── Public & KDS Staff PIN Portal Endpoints ──────────────────────────────────
const verifyKdsPin = async (req, res) => {
  try {
    const { features } = getLicenseConfig(db);
    if (features.kds === false) {
      return res.status(403).json({ success: false, code: 'FEATURE_DISABLED', message: 'KDS Displays are disabled by Super Admin.' });
    }
    const { pin, slug } = req.body;
    const cleanPin = validatePin(pin);
    if (!cleanPin) {
      return res.status(400).json({ success: false, message: 'Enter a valid 4 to 6 digit numeric PIN.' });
    }

    const candidates = slug
      ? db.prepare('SELECT * FROM kds_stations WHERE slug = ? AND is_active = 1').all(String(slug).trim())
      : db.prepare('SELECT * FROM kds_stations WHERE is_active = 1 ORDER BY id ASC').all();

    for (const station of candidates) {
      const matched = await bcrypt.compare(cleanPin, station.pin_hash);
      if (matched) {
        const token = jwt.sign(
          {
            type: 'kds',
            role: 'kitchen',
            kdsId: station.id,
            kdsSlug: station.slug,
            kdsName: station.name,
          },
          JWT_SECRET,
          { expiresIn: '24h' }
        );
        return res.json({
          success: true,
          data: {
            token,
            station: {
              id: station.id,
              name: station.name,
              slug: station.slug,
              description: station.description,
              color: station.color,
            },
          },
        });
      }
    }

    return res.status(401).json({
      success: false,
      message: slug ? 'Incorrect PIN for this KDS display.' : 'Invalid KDS PIN. Please try again.'
    });
  } catch (err) {
    console.error('verifyKdsPin error:', err);
    res.status(500).json({ success: false, message: 'PIN verification failed.' });
  }
};

const getKdsPublicInfo = (req, res) => {
  const { slug } = req.params;
  const station = db.prepare(`
    SELECT id, name, slug, description, color, is_active
    FROM kds_stations
    WHERE slug = ? AND is_active = 1
  `).get(slug);

  if (!station) {
    return res.status(404).json({ success: false, message: 'KDS display not found or inactive.' });
  }
  res.json({ success: true, data: station });
};

const getStationKots = (req, res) => {
  const { slug } = req.params;
  const station = db.prepare('SELECT id, name, slug, description, color, is_active FROM kds_stations WHERE slug = ?').get(slug);
  if (!station) {
    return res.status(404).json({ success: false, message: 'KDS display not found.' });
  }

  const kots = db.prepare(`
    SELECT k.*, COALESCE(NULLIF(TRIM(k.station), ''), 'Main Kitchen') as station,
           t.table_number, o.order_type, o.online_platform, o.is_online,
           o.customer_name, o.customer_phone, o.customer_address
    FROM kot k
    LEFT JOIN tables t ON k.table_id = t.id
    JOIN orders o ON k.order_id = o.id
    WHERE k.status != 'served'
      AND o.is_hidden = 0
      AND COALESCE(NULLIF(TRIM(k.station), ''), 'Main Kitchen') = ?
    ORDER BY k.generated_at ASC
  `).all(station.name);

  res.json({
    success: true,
    station,
    data: enrichKotsWithItems(kots),
  });
};

const getStationHistory = (req, res) => {
  const { slug } = req.params;
  const station = db.prepare('SELECT id, name, slug, description, color FROM kds_stations WHERE slug = ?').get(slug);
  if (!station) {
    return res.status(404).json({ success: false, message: 'KDS display not found.' });
  }

  const kots = db.prepare(`
    SELECT k.*, COALESCE(NULLIF(TRIM(k.station), ''), 'Main Kitchen') as station,
           t.table_number, o.order_type, o.online_platform, o.is_online,
           o.customer_name, o.customer_phone
    FROM kot k
    LEFT JOIN tables t ON k.table_id = t.id
    JOIN orders o ON k.order_id = o.id
    WHERE k.status = 'served'
      AND o.is_hidden = 0
      AND COALESCE(NULLIF(TRIM(k.station), ''), 'Main Kitchen') = ?
    ORDER BY k.updated_at DESC
    LIMIT 100
  `).all(station.name);

  res.json({
    success: true,
    station,
    data: enrichKotsWithItems(kots),
  });
};

const updateStationKotStatus = (req, res) => {
  const { slug, id } = req.params;
  const { status } = req.body;
  const VALID = new Set(['received', 'accepted', 'preparing', 'ready', 'served']);
  if (!VALID.has(status)) {
    return res.status(400).json({ success: false, message: 'Invalid KOT status.' });
  }

  const station = db.prepare('SELECT id, name, slug FROM kds_stations WHERE slug = ?').get(slug);
  if (!station) {
    return res.status(404).json({ success: false, message: 'KDS display not found.' });
  }

  const kotRow = db.prepare(`
    SELECT k.*, COALESCE(NULLIF(TRIM(k.station), ''), 'Main Kitchen') as resolved_station
    FROM kot k
    WHERE k.id = ?
  `).get(id);

  if (!kotRow) {
    return res.status(404).json({ success: false, message: 'KOT ticket not found.' });
  }
  if (kotRow.resolved_station !== station.name) {
    return res.status(403).json({ success: false, message: 'Ticket belongs to another KDS station.' });
  }

  db.prepare("UPDATE kot SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, id);

  const kot = db.prepare(`
    SELECT k.*, o.order_type, o.online_platform, o.is_online, COALESCE(k.waiter_id, o.waiter_id) as waiter_id
    FROM kot k
    LEFT JOIN orders o ON k.order_id = o.id
    WHERE k.id = ?
  `).get(id);

  if (req.io && kot) {
    const tableInfo = db.prepare('SELECT table_number, is_deleted FROM tables WHERE id = ?').get(kot.table_id);
    let resolvedTableNumber = tableInfo
      ? (tableInfo.is_deleted ? `${tableInfo.table_number} (Deleted)` : tableInfo.table_number)
      : `Table ${kot.table_id}`;
    if (kot.order_type === 'takeaway') resolvedTableNumber = 'Takeaway';
    if (kot.order_type === 'delivery') resolvedTableNumber = 'Free Home Delivery';

    const payload = {
      kotId: parseInt(id, 10),
      kotNumber: kot.kot_number,
      newStatus: status,
      orderId: kot.order_id,
      tableId: kot.table_id,
      tableNumber: resolvedTableNumber,
      orderType: kot.order_type,
      onlinePlatform: kot.online_platform,
      waiterId: kot.waiter_id || null,
      station: station.name,
    };

    req.io.of('/customer').to(`order:${kot.order_id}`).emit('kot:statusUpdate', payload);
    req.io.of('/customer').to(`table:${kot.table_id}`).emit('kot:statusUpdate', payload);
    req.io.of('/admin').to('admin:global').emit('kot:statusUpdate', payload);
    req.io.of('/kitchen').to('kitchen:global').emit('kot:statusUpdate', payload);
    req.io.of('/waiter').to('waiter:global').emit('kot:statusUpdate', payload);

    if (status === 'ready') {
      req.io.of('/waiter').to('waiter:global').emit('order:ready', {
        kotId: parseInt(id, 10),
        kotNumber: kot.kot_number,
        orderId: kot.order_id,
        tableId: kot.table_id,
        tableNumber: resolvedTableNumber,
        orderType: kot.order_type,
        onlinePlatform: kot.online_platform,
        waiterId: kot.waiter_id || null,
        station: station.name,
      });
    }
  }

  res.json({ success: true });
};

module.exports = {
  kdsAuth,
  listKdsStations,
  getStationsList,
  resetLegacyStations,
  createKdsStation,
  updateKdsStation,
  deleteKdsStation,
  verifyKdsPin,
  getKdsPublicInfo,
  getStationKots,
  getStationHistory,
  updateStationKotStatus,
};
