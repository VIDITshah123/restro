const db = require('../db');
const qrcode = require('qrcode');
const { checkQuota } = require('../utils/restaurantConfig');
const { getMenuBaseUrl, ensureTableQrCodesForBaseUrl } = require('../utils/tableQr');

const slugify = (text) => {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w-]+/g, '')
    .replace(/--+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '');
};

/**
 * Resolves the root primary table ID and all active table IDs in a merged group.
 * Always follows merged_with_id links up to the primary table (cycle-safe).
 */
const resolveMergedGroup = (tableId) => {
  const raw = String(tableId || '').trim();
  if (!raw) {
    return { primaryId: null, primaryTable: null, groupIds: [] };
  }

  const isNumeric = /^\d+$/.test(raw);
  const parsedId = isNumeric ? parseInt(raw, 10) : null;

  let current = isNumeric
    ? db.prepare('SELECT * FROM tables WHERE id = ? AND COALESCE(is_deleted, 0) = 0').get(parsedId)
    : db.prepare('SELECT * FROM tables WHERE LOWER(slug) = LOWER(?) AND COALESCE(is_deleted, 0) = 0').get(raw);

  // Fallback: match normalized table_number (e.g. "table01" -> "Table 01") if old slug/name was deleted & recreated
  if (!current && !isNumeric) {
    const normalizedRaw = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (normalizedRaw) {
      const candidates = db.prepare(
        'SELECT * FROM tables WHERE COALESCE(is_deleted, 0) = 0 AND id NOT IN (9991, 9992)'
      ).all();
      current = candidates.find(t =>
        String(t.table_number || '').toLowerCase().replace(/[^a-z0-9]/g, '') === normalizedRaw ||
        String(t.slug || '').toLowerCase().replace(/[^a-z0-9]/g, '') === normalizedRaw
      ) || null;
    }
  }

  if (!current) {
    return { primaryId: null, primaryTable: null, groupIds: [] };
  }

  const visited = new Set([current.id]);
  while (current.merged_with_id && !visited.has(current.merged_with_id)) {
    const parent = db.prepare('SELECT * FROM tables WHERE id = ? AND COALESCE(is_deleted, 0) = 0').get(current.merged_with_id);
    if (!parent) break;
    visited.add(parent.id);
    current = parent;
  }

  const primaryId = current.id;
  const members = db.prepare(
    'SELECT id FROM tables WHERE (id = ? OR merged_with_id = ?) AND COALESCE(is_deleted, 0) = 0'
  ).all(primaryId, primaryId);

  const groupIds = members.length > 0 ? members.map(m => m.id) : [primaryId];
  return { primaryId, primaryTable: current, groupIds };
};

// ── Table Groups ──────────────────────────────────────────────────────────────

const getTableGroups = (req, res) => {
  const groups = db.prepare('SELECT * FROM table_groups ORDER BY sort_order ASC, name ASC').all();
  res.json({ success: true, data: groups });
};

const createTableGroup = (req, res) => {
  const { name, sort_order = 0 } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, message: 'Group name is required.' });
  }
  try {
    const info = db.prepare('INSERT INTO table_groups (name, sort_order) VALUES (?, ?)').run(name.trim(), sort_order);
    const group = db.prepare('SELECT * FROM table_groups WHERE id = ?').get(info.lastInsertRowid);
    res.json({ success: true, data: group });
  } catch (error) {
    if (error.message.includes('UNIQUE')) {
      return res.status(409).json({ success: false, message: `Group "${name}" already exists.` });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

const deleteTableGroup = (req, res) => {
  const { id } = req.params;
  try {
    const inUse = db.prepare('SELECT COUNT(*) as count FROM tables WHERE group_id = ? AND COALESCE(is_deleted, 0) = 0').get(id);
    if (inUse.count > 0) {
      return res.status(409).json({ success: false, message: 'Cannot delete group: active tables are assigned to it. Remove tables from this group first.' });
    }
    db.transaction(() => {
      db.prepare('UPDATE tables SET group_id = NULL WHERE group_id = ? AND COALESCE(is_deleted, 0) = 1').run(id);
      db.prepare('DELETE FROM table_groups WHERE id = ?').run(id);
    })();
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── Tables CRUD ───────────────────────────────────────────────────────────────

const getTables = async (req, res) => {
  try {
    await ensureTableQrCodesForBaseUrl(db, getMenuBaseUrl(req));
  } catch (err) {
    console.warn('[QR Sync] Table QR refresh skipped:', err.message);
  }
  const includeSystem = req.query.includeSystem === 'true';
  const query = includeSystem
    ? `SELECT t.*, tg.name as group_name FROM tables t LEFT JOIN table_groups tg ON t.group_id = tg.id WHERE COALESCE(t.is_deleted, 0) = 0 ORDER BY t.id ASC`
    : `SELECT t.*, tg.name as group_name FROM tables t LEFT JOIN table_groups tg ON t.group_id = tg.id WHERE COALESCE(t.is_deleted, 0) = 0 AND t.id NOT IN (9991, 9992) AND t.table_number NOT IN ('Takeaway', 'Free Home Delivery') ORDER BY t.id ASC`;
  const tables = db.prepare(query).all();
  res.json({ success: true, data: tables });
};

const getTableById = async (req, res) => {
  try {
    await ensureTableQrCodesForBaseUrl(db, getMenuBaseUrl(req));
  } catch (err) {
    console.warn('[QR Sync] Table QR refresh skipped:', err.message);
  }
  const { tableId } = req.params;
  const isNumeric = /^\d+$/.test(tableId);
  const table = db.prepare(
    `SELECT t.*, tg.name as group_name 
     FROM tables t 
     LEFT JOIN table_groups tg ON t.group_id = tg.id 
     WHERE (${isNumeric ? 't.id = ? OR ' : ''}t.slug = ?) AND COALESCE(t.is_deleted, 0) = 0`
  ).get(...(isNumeric ? [parseInt(tableId), tableId] : [tableId]));

  if (!table) {
    return res.status(404).json({ success: false, message: 'Table not found' });
  }

  if (table.merged_with_id) {
    const { primaryId, primaryTable } = resolveMergedGroup(table.id);
    if (primaryTable && primaryId !== table.id) {
      table.primary_table_id = primaryId;
      table.primary_table_number = primaryTable.table_number;
    }
  }
  res.json({ success: true, data: table });
};

const createTable = async (req, res) => {
  const { table_number, capacity = 4, group_id = null, custom_slug = '' } = req.body;
  const cleanNumber = String(table_number || '').trim();
  if (!cleanNumber) {
    return res.status(400).json({ success: false, message: 'Table number is required.' });
  }
  try {
    // Reject only if an ACTIVE (non-deleted) table already uses this name
    const activeSameName = db.prepare(
      'SELECT id FROM tables WHERE LOWER(table_number) = LOWER(?) AND COALESCE(is_deleted, 0) = 0'
    ).get(cleanNumber);
    if (activeSameName) {
      return res.status(409).json({ success: false, message: `Table "${cleanNumber}" already exists.` });
    }

    const quota = checkQuota(db, {
      limitField: 'maxTables',
      usageField: 'tables',
      label: 'Dining Tables'
    });
    if (!quota.allowed) {
      return res.status(403).json({
        success: false,
        code: 'QUOTA_EXCEEDED',
        message: quota.message,
        quota
      });
    }

    // Determine group name for default slug
    let groupPrefix = '';
    if (group_id) {
      const g = db.prepare('SELECT name FROM table_groups WHERE id = ?').get(group_id);
      if (g) groupPrefix = g.name;
    }

    let slug = custom_slug && custom_slug.trim()
      ? slugify(custom_slug)
      : slugify(`${groupPrefix ? groupPrefix + '-' : ''}${cleanNumber}`);

    if (!slug) {
      slug = `table-${Date.now()}`;
    }

    const softDeletedMatch = db.prepare(
      'SELECT id FROM tables WHERE LOWER(table_number) = LOWER(?) AND COALESCE(is_deleted, 0) = 1 LIMIT 1'
    ).get(cleanNumber);

    // Release slug held by any soft-deleted table, or suffix if held by another active table
    const slugOwner = db.prepare('SELECT id, COALESCE(is_deleted, 0) as is_deleted FROM tables WHERE slug = ?').get(slug);
    if (slugOwner) {
      if (slugOwner.is_deleted === 1) {
        db.prepare('UPDATE tables SET slug = NULL WHERE id = ?').run(slugOwner.id);
      } else if (!softDeletedMatch || slugOwner.id !== softDeletedMatch.id) {
        slug = `${slug}-${Math.floor(100 + Math.random() * 900)}`;
      }
    }

    let tableId;
    if (softDeletedMatch) {
      // Reactivate the previously soft-deleted table cleanly
      tableId = softDeletedMatch.id;
      db.prepare(`
        UPDATE tables
        SET table_number = ?, capacity = ?, group_id = ?, slug = ?,
            is_deleted = 0, status = 'free', is_occupied = 0, merged_with_id = NULL,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(cleanNumber, capacity, group_id || null, slug, tableId);
    } else {
      const info = db.prepare(
        'INSERT INTO tables (table_number, capacity, group_id, slug, is_deleted) VALUES (?, ?, ?, ?, 0)'
      ).run(cleanNumber, capacity, group_id || null, slug);
      tableId = info.lastInsertRowid;
    }

    // Generate QR code pointing to frontend custom slug URL
    const menuUrl = `${getMenuBaseUrl(req)}/menu/${slug}`;
    const qr_code_url = await qrcode.toDataURL(menuUrl);

    db.prepare('UPDATE tables SET qr_code_url = ? WHERE id = ?').run(qr_code_url, tableId);

    const table = db.prepare(
      `SELECT t.*, tg.name as group_name FROM tables t LEFT JOIN table_groups tg ON t.group_id = tg.id WHERE t.id = ?`
    ).get(tableId);

    res.json({ success: true, data: table });
  } catch (error) {
    if (error.message.includes('UNIQUE')) {
      return res.status(409).json({ success: false, message: `Table "${cleanNumber}" or slug already exists.` });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

const updateTable = async (req, res) => {
  const { id } = req.params;
  const parsedId = parseInt(id);
  const { table_number, capacity, group_id, custom_slug } = req.body;

  if (!parsedId || parsedId === 9991 || parsedId === 9992) {
    return res.status(400).json({ success: false, message: 'Cannot edit system order channels.' });
  }
  if (!table_number || !String(table_number).trim()) {
    return res.status(400).json({ success: false, message: 'Table name / number is required.' });
  }

  try {
    const table = db.prepare('SELECT * FROM tables WHERE id = ? AND COALESCE(is_deleted, 0) = 0').get(parsedId);
    if (!table) {
      return res.status(404).json({ success: false, message: 'Table not found.' });
    }

    if ((table.status || 'free') !== 'free' || Number(table.is_occupied) === 1) {
      return res.status(409).json({ success: false, message: 'Table can only be edited when its status is Free.' });
    }

    const activeOrders = db.prepare(
      "SELECT COUNT(*) as count FROM orders WHERE table_id = ? AND is_hidden = 0 AND status NOT IN ('billed', 'cancelled')"
    ).get(parsedId);
    if (activeOrders.count > 0) {
      return res.status(409).json({ success: false, message: 'Cannot edit table while it has active unbilled orders.' });
    }

    const nextGroupId = group_id !== undefined ? (group_id ? parseInt(group_id) : null) : table.group_id;
    const isMerged = Boolean(table.merged_with_id) ||
      Boolean(db.prepare('SELECT id FROM tables WHERE merged_with_id = ? AND COALESCE(is_deleted, 0) = 0 LIMIT 1').get(parsedId));
    if (isMerged && (table.group_id || null) !== (nextGroupId || null)) {
      return res.status(409).json({ success: false, message: 'Unmerge this table before changing its group.' });
    }

    const cleanNumber = String(table_number).trim();
    const dupTable = db.prepare(
      'SELECT id FROM tables WHERE LOWER(table_number) = LOWER(?) AND id != ? AND COALESCE(is_deleted, 0) = 0'
    ).get(cleanNumber, parsedId);
    if (dupTable) {
      return res.status(409).json({ success: false, message: `Table "${cleanNumber}" already exists.` });
    }

    const nextCapacity = capacity !== undefined ? Math.max(1, parseInt(capacity) || 4) : (table.capacity || 4);

    let groupPrefix = '';
    if (nextGroupId) {
      const grp = db.prepare('SELECT id, name FROM table_groups WHERE id = ?').get(nextGroupId);
      if (!grp) {
        return res.status(404).json({ success: false, message: 'Selected table group does not exist.' });
      }
      groupPrefix = grp.name;
    }

    let slug = custom_slug !== undefined && String(custom_slug).trim() !== ''
      ? slugify(custom_slug)
      : slugify(`${groupPrefix ? groupPrefix + '-' : ''}${cleanNumber}`);
    if (!slug) {
      slug = `table-${parsedId}`;
    }
    const existingSlug = db.prepare('SELECT id FROM tables WHERE slug = ? AND id != ?').get(slug, parsedId);
    if (existingSlug) {
      slug = `${slug}-${Math.floor(100 + Math.random() * 900)}`;
    }

    const menuUrl = `${getMenuBaseUrl(req)}/menu/${slug}`;
    const qr_code_url = await qrcode.toDataURL(menuUrl);

    db.prepare(`
      UPDATE tables
      SET table_number = ?, capacity = ?, group_id = ?, slug = ?, qr_code_url = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(cleanNumber, nextCapacity, nextGroupId, slug, qr_code_url, parsedId);

    const updated = db.prepare(
      'SELECT t.*, tg.name as group_name FROM tables t LEFT JOIN table_groups tg ON t.group_id = tg.id WHERE t.id = ?'
    ).get(parsedId);

    if (req.io) {
      req.io.of('/admin').emit('table:updated', updated);
      req.io.of('/waiter').emit('table:updated', updated);
    }

    res.json({ success: true, data: updated, message: `Table "${cleanNumber}" updated.` });
  } catch (error) {
    if (error.message.includes('UNIQUE')) {
      return res.status(409).json({ success: false, message: `Table "${table_number}" or slug already exists.` });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

const deleteTable = (req, res) => {
  const { id } = req.params;
  try {
    const parsedId = parseInt(id);
    if (parsedId === 9991 || parsedId === 9992) {
      return res.status(400).json({ success: false, message: 'Cannot delete system order channels (Takeaway / Delivery).' });
    }

    const table = db.prepare('SELECT * FROM tables WHERE id = ?').get(parsedId);
    if (!table) {
      return res.status(404).json({ success: false, message: 'Table not found.' });
    }

    // Check if table currently has unbilled active orders
    const activeOrders = db.prepare(`
      SELECT COUNT(*) as count FROM orders 
      WHERE table_id = ? AND is_hidden = 0 AND status NOT IN ('billed', 'cancelled')
    `).get(parsedId);

    if (activeOrders.count > 0) {
      return res.status(409).json({
        success: false,
        message: 'Cannot delete table with active unbilled orders. Please bill or clear its active session first.'
      });
    }

    // Soft delete table - keep all past orders, KOTs, and reports completely intact!
    db.transaction(() => {
      // Unmerge any tables linked with this table
      db.prepare('UPDATE tables SET merged_with_id = NULL WHERE id = ? OR merged_with_id = ?').run(parsedId, parsedId);

      // Set table as deleted & free; release its slug and group link
      db.prepare(`
        UPDATE tables 
        SET is_deleted = 1, slug = NULL, group_id = NULL, status = 'free', is_occupied = 0, merged_with_id = NULL, updated_at = datetime('now')
        WHERE id = ?
      `).run(parsedId);
    })();

    if (req.io) {
      req.io.of('/admin').emit('table:statusChanged', { tableId: parsedId, status: 'free' });
      req.io.of('/waiter').emit('table:statusChanged', { tableId: parsedId, status: 'free' });
    }

    res.json({ success: true, message: `Table "${table.table_number}" deleted successfully. Past records have been preserved.` });
  } catch (error) {
    console.error('Delete table error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── Table Status ──────────────────────────────────────────────────────────────

const updateTableStatus = (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  const parsedId = parseInt(id);

  const validStatuses = ['free', 'occupied'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({
      success: false,
      message: `Invalid status. Can only set 'free' or 'occupied' manually. 'hold' is set automatically when an order is placed.`
    });
  }

  try {
    const table = db.prepare('SELECT id, status, merged_with_id FROM tables WHERE id = ? AND COALESCE(is_deleted, 0) = 0').get(parsedId);
    if (!table) return res.status(404).json({ success: false, message: 'Table not found.' });

    const { primaryId, groupIds } = resolveMergedGroup(parsedId);
    const placeholders = groupIds.map(() => '?').join(',');
    const groupRows = db.prepare(`SELECT id, status FROM tables WHERE id IN (${placeholders})`).all(...groupIds);

    if (groupRows.some(t => t.status === 'hold')) {
      return res.status(409).json({ success: false, message: 'Table group has an active order. Bill the primary table first before changing status.' });
    }

    const isOccupied = status !== 'free' ? 1 : 0;
    db.prepare(`UPDATE tables SET status = ?, is_occupied = ?, updated_at = datetime('now') WHERE id IN (${placeholders})`)
      .run(status, isOccupied, ...groupIds);

    if (req.io) {
      for (const gid of groupIds) {
        req.io.of('/admin').emit('table:statusChanged', { tableId: gid, status });
        req.io.of('/waiter').emit('table:statusChanged', { tableId: gid, status });
      }
    }

    res.json({ success: true, data: { tableId: parsedId, primaryId, updatedIds: groupIds, status } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── Table Merging ─────────────────────────────────────────────────────────────

const mergeTables = (req, res) => {
  const { tableId1, tableId2 } = req.body;
  if (!tableId1 || !tableId2) {
    return res.status(400).json({ success: false, message: 'Both tableId1 and tableId2 are required.' });
  }
  if (parseInt(tableId1) === parseInt(tableId2)) {
    return res.status(400).json({ success: false, message: 'Cannot merge a table with itself.' });
  }
  try {
    const t1 = db.prepare('SELECT * FROM tables WHERE id = ? AND COALESCE(is_deleted, 0) = 0').get(tableId1);
    const t2 = db.prepare('SELECT * FROM tables WHERE id = ? AND COALESCE(is_deleted, 0) = 0').get(tableId2);
    if (!t1 || !t2) return res.status(404).json({ success: false, message: 'One or both tables not found.' });

    if ((t1.group_id || null) !== (t2.group_id || null)) {
      return res.status(409).json({
        success: false,
        message: 'Tables from different groups cannot be merged. Please select tables from the same group.'
      });
    }

    const primaryGroup = resolveMergedGroup(t1.id);
    const secondaryGroup = resolveMergedGroup(t2.id);

    if (primaryGroup.primaryId === secondaryGroup.primaryId) {
      return res.status(409).json({ success: false, message: 'These tables are already in the same merged group.' });
    }

    const allInvolvedIds = [...new Set([...primaryGroup.groupIds, ...secondaryGroup.groupIds])];
    const placeholders = allInvolvedIds.map(() => '?').join(',');
    const involvedRows = db.prepare(`SELECT id, status FROM tables WHERE id IN (${placeholders})`).all(...allInvolvedIds);

    if (involvedRows.some(r => r.status === 'hold')) {
      return res.status(409).json({ success: false, message: 'Cannot merge tables with active orders. Please bill all orders first.' });
    }

    const finalPrimaryId = primaryGroup.primaryId;
    const anyOccupied = involvedRows.some(r => r.status === 'occupied');
    const syncedStatus = anyOccupied ? 'occupied' : 'free';
    const syncedOccupied = anyOccupied ? 1 : 0;

    db.transaction(() => {
      // Merge t2 (and any tables previously merged into t2) directly under finalPrimaryId
      for (const sid of secondaryGroup.groupIds) {
        if (sid !== finalPrimaryId) {
          db.prepare('UPDATE tables SET merged_with_id = ? WHERE id = ?').run(finalPrimaryId, sid);
        }
      }
      // Sync status across the entire merged group
      db.prepare(`UPDATE tables SET status = ?, is_occupied = ?, updated_at = datetime('now') WHERE id IN (${placeholders})`)
        .run(syncedStatus, syncedOccupied, ...allInvolvedIds);
    })();

    if (req.io) {
      req.io.of('/admin').emit('table:merged', { tableId1: finalPrimaryId, tableId2: parseInt(tableId2) });
      for (const gid of allInvolvedIds) {
        req.io.of('/admin').emit('table:statusChanged', { tableId: gid, status: syncedStatus });
        req.io.of('/waiter').emit('table:statusChanged', { tableId: gid, status: syncedStatus });
      }
    }

    res.json({ success: true, data: { mergedIntoTableId: finalPrimaryId, mergedTableId: parseInt(tableId2), status: syncedStatus } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const unmergeTables = (req, res) => {
  const { id } = req.params;
  const parsedId = parseInt(id);
  try {
    const target = db.prepare('SELECT * FROM tables WHERE id = ? AND COALESCE(is_deleted, 0) = 0').get(parsedId);
    if (!target) {
      return res.status(404).json({ success: false, message: 'Table not found.' });
    }

    let releasedIds = [];
    db.transaction(() => {
      if (target.merged_with_id) {
        // Unmerge only this secondary table so other siblings stay merged with primary
        db.prepare('UPDATE tables SET merged_with_id = NULL WHERE id = ?').run(parsedId);
        releasedIds = [parsedId];
      } else {
        // Primary table unmerge: release all tables merged into it
        const children = db.prepare('SELECT id FROM tables WHERE merged_with_id = ? AND COALESCE(is_deleted, 0) = 0').all(parsedId);
        releasedIds = children.map(c => c.id);
        db.prepare('UPDATE tables SET merged_with_id = NULL WHERE merged_with_id = ?').run(parsedId);
      }

      // Reset unmerged secondary tables to free if they have no direct unbilled orders
      for (const rid of releasedIds) {
        const directOrders = db.prepare("SELECT COUNT(*) as count FROM orders WHERE table_id = ? AND status != 'billed'").get(rid);
        if (directOrders.count === 0) {
          db.prepare("UPDATE tables SET status = 'free', is_occupied = 0, updated_at = datetime('now') WHERE id = ?").run(rid);
        }
      }
    })();

    if (req.io) {
      req.io.of('/admin').emit('table:unmerged', { tableId: parsedId, releasedIds });
      for (const rid of releasedIds) {
        req.io.of('/admin').emit('table:statusChanged', { tableId: rid, status: 'free' });
        req.io.of('/waiter').emit('table:statusChanged', { tableId: rid, status: 'free' });
      }
    }
    res.json({ success: true, releasedIds });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── Table Transfer / Swap (Move Session to Another Table) ────────────────────
const transferTableSession = (req, res) => {
  const { sourceTableId, targetTableId } = req.body;
  if (!sourceTableId || !targetTableId) {
    return res.status(400).json({ success: false, message: 'Source and target table IDs are required.' });
  }
  if (parseInt(sourceTableId) === parseInt(targetTableId)) {
    return res.status(400).json({ success: false, message: 'Source and target table cannot be the same.' });
  }

  try {
    const source = db.prepare('SELECT * FROM tables WHERE id = ? AND COALESCE(is_deleted, 0) = 0').get(parseInt(sourceTableId));
    const target = db.prepare('SELECT * FROM tables WHERE id = ? AND COALESCE(is_deleted, 0) = 0').get(parseInt(targetTableId));
    if (!source || !target) {
      return res.status(404).json({ success: false, message: 'Source or target table not found.' });
    }

    const sourceGroup = resolveMergedGroup(source.id);
    const targetGroup = resolveMergedGroup(target.id);

    if (sourceGroup.primaryId === targetGroup.primaryId) {
      return res.status(409).json({ success: false, message: 'Source and target belong to the same merged group.' });
    }

    const targetPh = targetGroup.groupIds.map(() => '?').join(',');
    const targetRows = db.prepare(`SELECT id, status FROM tables WHERE id IN (${targetPh})`).all(...targetGroup.groupIds);
    if (targetRows.some(r => r.status === 'hold')) {
      return res.status(409).json({
        success: false,
        message: 'Target table already has an active order. Please transfer to a Free or Guests Seated table.'
      });
    }

    const sourcePh = sourceGroup.groupIds.map(() => '?').join(',');
    const sourceRows = db.prepare(`SELECT id, status FROM tables WHERE id IN (${sourcePh})`).all(...sourceGroup.groupIds);
    const activeOrders = db.prepare(
      `SELECT id FROM orders WHERE table_id IN (${sourcePh}) AND status != 'billed'`
    ).all(...sourceGroup.groupIds);

    const hasActiveOrders = activeOrders.length > 0 || sourceRows.some(r => r.status === 'hold');
    const newTargetStatus = hasActiveOrders ? 'hold' : (sourceRows.some(r => r.status === 'occupied') ? 'occupied' : 'free');
    const newTargetOccupied = newTargetStatus === 'free' ? 0 : 1;

    db.transaction(() => {
      if (activeOrders.length > 0) {
        const ordPh = activeOrders.map(() => '?').join(',');
        const ordIds = activeOrders.map(o => o.id);
        db.prepare(`UPDATE orders SET table_id = ?, updated_at = datetime('now') WHERE id IN (${ordPh})`)
          .run(targetGroup.primaryId, ...ordIds);
        db.prepare(`UPDATE kot SET table_id = ?, updated_at = datetime('now') WHERE order_id IN (${ordPh})`)
          .run(targetGroup.primaryId, ...ordIds);
      }

      // Move any unread customer reports for active session
      db.prepare(`UPDATE customer_reports SET table_id = ? WHERE table_id IN (${sourcePh}) AND status = 'unread'`)
        .run(targetGroup.primaryId, ...sourceGroup.groupIds);

      // Free source tables & activate target tables
      db.prepare(`UPDATE tables SET status = 'free', is_occupied = 0, updated_at = datetime('now') WHERE id IN (${sourcePh})`)
        .run(...sourceGroup.groupIds);
      db.prepare(`UPDATE tables SET status = ?, is_occupied = ?, updated_at = datetime('now') WHERE id IN (${targetPh})`)
        .run(newTargetStatus, newTargetOccupied, ...targetGroup.groupIds);
    })();

    if (req.io) {
      for (const sid of sourceGroup.groupIds) {
        req.io.of('/admin').emit('table:statusChanged', { tableId: sid, status: 'free' });
        req.io.of('/waiter').emit('table:statusChanged', { tableId: sid, status: 'free' });
      }
      for (const tid of targetGroup.groupIds) {
        req.io.of('/admin').emit('table:statusChanged', { tableId: tid, status: newTargetStatus });
        req.io.of('/waiter').emit('table:statusChanged', { tableId: tid, status: newTargetStatus });
      }
      const transferPayload = {
        fromTableId: sourceGroup.primaryId,
        fromTableNumber: sourceGroup.primaryTable?.table_number || source.table_number,
        toTableId: targetGroup.primaryId,
        toTableNumber: targetGroup.primaryTable?.table_number || target.table_number
      };
      req.io.of('/admin').emit('table:transferred', transferPayload);
      req.io.of('/kitchen').emit('table:transferred', transferPayload);
      req.io.of('/waiter').emit('table:transferred', transferPayload);
    }

    res.json({
      success: true,
      message: `Session moved from ${sourceGroup.primaryTable?.table_number || source.table_number} to ${targetGroup.primaryTable?.table_number || target.table_number}.`,
      data: {
        fromTableId: sourceGroup.primaryId,
        toTableId: targetGroup.primaryId,
        movedOrdersCount: activeOrders.length,
        targetStatus: newTargetStatus
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  resolveMergedGroup,
  getTables,
  getTableById,
  createTable,
  updateTable,
  deleteTable,
  updateTableStatus,
  mergeTables,
  unmergeTables,
  transferTableSession,
  getTableGroups,
  createTableGroup,
  deleteTableGroup
};
