const db = require('../db');

const getKot = (req, res) => {
  const kots = db.prepare(`
    SELECT k.*,
      CASE
        WHEN k.order_type = 'takeaway' OR o.order_type = 'takeaway' THEN 'Takeaway'
        WHEN k.order_type = 'delivery' OR o.order_type = 'delivery' THEN 'Free Home Delivery'
        WHEN t.is_deleted = 1 THEN COALESCE(t.table_number, 'Table ' || k.table_id) || ' (Deleted)'
        ELSE COALESCE(t.table_number, 'Table ' || k.table_id)
      END as table_number,
      COALESCE(k.order_type, o.order_type, 'dine_in') as order_type,
      COALESCE(o.is_online, 0) as is_online,
      COALESCE(k.online_platform, o.online_platform, '') as online_platform,
      COALESCE(k.customer_name, o.customer_name, '') as customer_name,
      COALESCE(k.customer_phone, o.customer_phone, '') as customer_phone,
      COALESCE(k.customer_address, o.customer_address, '') as customer_address
    FROM kot k
    LEFT JOIN orders o ON k.order_id = o.id
    LEFT JOIN tables t ON k.table_id = t.id
    WHERE k.status != 'served'
    ORDER BY k.generated_at ASC
  `).all();

  for (const kot of kots) {
    // Check if this KOT has specific items recorded in kot_items (incremental KOT)
    const kotItemIds = db.prepare(`
      SELECT order_item_id FROM kot_items WHERE kot_id = ?
    `).all(kot.id).map(r => r.order_item_id);

    if (kotItemIds.length > 0) {
      // Fetch only the specific items for this KOT
      const placeholders = kotItemIds.map(() => '?').join(',');
      kot.items = db.prepare(`
        SELECT oi.id, oi.quantity, oi.special_notes, oi.menu_item_id,
               oi.is_cancelled, oi.cancelled_at, oi.cancelled_reason,
               m.name, m.is_veg, m.description, m.category
        FROM order_items oi
        JOIN menu_items m ON oi.menu_item_id = m.id
        WHERE oi.id IN (${placeholders})
      `).all(...kotItemIds);
    } else {
      // Legacy KOT without kot_items — show all non-cancelled items for this order
      kot.items = db.prepare(`
        SELECT oi.id, oi.quantity, oi.special_notes, oi.menu_item_id,
               oi.is_cancelled, oi.cancelled_at, oi.cancelled_reason,
               m.name, m.is_veg, m.description, m.category
        FROM order_items oi
        JOIN menu_items m ON oi.menu_item_id = m.id
        WHERE oi.order_id = ? AND (oi.is_cancelled = 0 OR oi.is_cancelled IS NULL)
      `).all(kot.order_id);
    }
  }

  res.json({ success: true, data: kots });
};

const getKotHistory = (req, res) => {
  const { start, end } = req.query;

  let query = `
    SELECT k.*,
      CASE
        WHEN k.order_type = 'takeaway' OR o.order_type = 'takeaway' THEN 'Takeaway'
        WHEN k.order_type = 'delivery' OR o.order_type = 'delivery' THEN 'Free Home Delivery'
        WHEN t.is_deleted = 1 THEN COALESCE(t.table_number, 'Table ' || k.table_id) || ' (Deleted)'
        ELSE COALESCE(t.table_number, 'Table ' || k.table_id)
      END as table_number,
      COALESCE(k.order_type, o.order_type, 'dine_in') as order_type,
      COALESCE(o.is_online, 0) as is_online,
      COALESCE(k.online_platform, o.online_platform, '') as online_platform,
      COALESCE(k.customer_name, o.customer_name, '') as customer_name,
      COALESCE(k.customer_phone, o.customer_phone, '') as customer_phone,
      COALESCE(k.customer_address, o.customer_address, '') as customer_address
    FROM kot k
    LEFT JOIN orders o ON k.order_id = o.id
    LEFT JOIN tables t ON k.table_id = t.id
    WHERE k.status = 'served'
  `;
  const params = [];

  if (start) {
    query += ` AND k.generated_at >= ?`;
    params.push(start);
  }
  if (end) {
    query += ` AND k.generated_at < datetime(?, '+1 day')`;
    params.push(end);
  }

  query += ` ORDER BY k.generated_at DESC LIMIT 500`;
  const kots = db.prepare(query).all(...params);

  for (const kot of kots) {
    const kotItemIds = db.prepare(`
      SELECT order_item_id FROM kot_items WHERE kot_id = ?
    `).all(kot.id).map(r => r.order_item_id);

    if (kotItemIds.length > 0) {
      const placeholders = kotItemIds.map(() => '?').join(',');
      kot.items = db.prepare(`
        SELECT oi.id, oi.quantity, oi.special_notes, oi.menu_item_id,
               oi.is_cancelled, oi.cancelled_at, oi.cancelled_reason,
               m.name, m.is_veg, m.description, m.category
        FROM order_items oi
        JOIN menu_items m ON oi.menu_item_id = m.id
        WHERE oi.id IN (${placeholders})
      `).all(...kotItemIds);
    } else {
      kot.items = db.prepare(`
        SELECT oi.id, oi.quantity, oi.special_notes, oi.menu_item_id,
               oi.is_cancelled, oi.cancelled_at, oi.cancelled_reason,
               m.name, m.is_veg, m.description, m.category
        FROM order_items oi
        JOIN menu_items m ON oi.menu_item_id = m.id
        WHERE oi.order_id = ? AND (oi.is_cancelled = 0 OR oi.is_cancelled IS NULL)
      `).all(kot.order_id);
    }
  }

  res.json({ success: true, data: kots });
};

const updateKotStatus = (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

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
      kotId: parseInt(id),
      kotNumber: kot.kot_number,
      station: kot.station || 'Main Kitchen',
      newStatus: status,
      orderId: kot.order_id,
      tableId: kot.table_id,
      tableNumber: resolvedTableNumber,
      orderType: kot.order_type,
      onlinePlatform: kot.online_platform,
      waiterId: kot.waiter_id || null
    };

    req.io.of('/customer').to(`order:${kot.order_id}`).emit('kot:statusUpdate', payload);
    req.io.of('/customer').to(`table:${kot.table_id}`).emit('kot:statusUpdate', payload);
    req.io.of('/admin').to('admin:global').emit('kot:statusUpdate', payload);
    req.io.of('/kitchen').to('kitchen:global').emit('kot:statusUpdate', payload);
    req.io.of('/waiter').to('waiter:global').emit('kot:statusUpdate', payload);

    if (status === 'ready') {
      req.io.of('/waiter').to('waiter:global').emit('order:ready', {
        kotId: parseInt(id),
        kotNumber: kot.kot_number,
        station: kot.station || 'Main Kitchen',
        orderId: kot.order_id,
        tableId: kot.table_id,
        tableNumber: resolvedTableNumber,
        orderType: kot.order_type,
        onlinePlatform: kot.online_platform,
        waiterId: kot.waiter_id || null
      });
    }
  }

  res.json({ success: true });
};

module.exports = {
  getKot,
  getKotHistory,
  updateKotStatus
};
