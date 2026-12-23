const db = require('../db');
const kotService = require('../services/kotService');
const { resolveMergedGroup } = require('./tableController');
const { getBillingConfig, computeTaxesAndCharges } = require('../utils/taxConfig');
const { isPureVeg, getLicenseConfig } = require('../utils/restaurantConfig');

const findBlockedNonVegItems = (items) => {
  if (!isPureVeg(db) || !Array.isArray(items) || items.length === 0) return [];
  const ids = [...new Set(items.map(it => parseInt(it.menuItemId || it.menu_item_id || it.id, 10)).filter(Boolean))];
  if (ids.length === 0) return [];
  const ph = ids.map(() => '?').join(',');
  return db.prepare(`SELECT id, name FROM menu_items WHERE id IN (${ph}) AND is_veg = 0`).all(...ids);
};

const resolveItemStation = (menuItemId) => {
  const row = db.prepare(`
    SELECT COALESCE(NULLIF(TRIM(m.station), ''), NULLIF(TRIM(c.station), ''), '') as station
    FROM menu_items m
    LEFT JOIN categories c ON LOWER(m.category) = LOWER(c.name)
    WHERE m.id = ?
  `).get(menuItemId);

  const candidate = row ? row.station : '';
  const activeStations = db.prepare('SELECT name FROM kds_stations WHERE is_active = 1 ORDER BY id ASC').all().map((r) => r.name);

  if (activeStations.length > 0) {
    if (candidate && activeStations.includes(candidate)) {
      return candidate;
    }
    return activeStations.includes('Main Kitchen') ? 'Main Kitchen' : activeStations[0];
  }

  return candidate || 'Main Kitchen';
};

const createStationKots = ({ orderId, tableId, orderType, onlinePlatform, customerName, customerPhone, customerAddress, waiterId, itemIdStationPairs }) => {
  const byStation = new Map();
  for (const { orderItemId, station } of itemIdStationPairs) {
    const st = station || 'Main Kitchen';
    if (!byStation.has(st)) byStation.set(st, []);
    byStation.get(st).push(orderItemId);
  }

  const insertKot = db.prepare(`
    INSERT INTO kot (kot_number, order_id, table_id, status, station, order_type, online_platform, customer_name, customer_phone, customer_address, waiter_id)
    VALUES (?, ?, ?, 'received', ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertKotItem = db.prepare('INSERT OR IGNORE INTO kot_items (kot_id, order_item_id) VALUES (?, ?)');

  const createdKots = [];
  for (const [station, oiIds] of byStation.entries()) {
    const kotNumber = kotService.generateKotNumber();
    const kotInfo = insertKot.run(
      kotNumber, orderId, tableId, station, orderType || 'dine_in',
      onlinePlatform || '', customerName || '', customerPhone || '', customerAddress || '', waiterId || null
    );
    const kotId = kotInfo.lastInsertRowid;
    for (const oiId of oiIds) {
      insertKotItem.run(kotId, oiId);
    }
    createdKots.push({ kotId, kotNumber, station, orderItemIds: oiIds });
  }
  return createdKots;
};

const applyDiscountsAndSettleOrders = ({ orderIds, discountType = 'none', discountValue = 0, discountReason = '', couponCode = '', approvedBy = 'Admin', paymentMethod = 'Cash', sessionId }) => {
  if (!orderIds || orderIds.length === 0) {
    return { subtotal: 0, discountAmount: 0, taxAmount: 0, taxBreakdown: [], grandTotal: 0 };
  }

  const ph = orderIds.map(() => '?').join(',');
  const orders = db.prepare(`SELECT id, total_amount, subtotal_amount, order_type FROM orders WHERE id IN (${ph})`).all(...orderIds);
  const grossSubtotal = orders.reduce((s, o) => s + (o.subtotal_amount > 0 ? o.subtotal_amount : o.total_amount), 0);
  const primaryOrderType = orders[0]?.order_type || 'dine_in';

  const parsedVal = Math.max(0, parseFloat(discountValue) || 0);
  let totalDiscount = 0;
  if (discountType === 'percent') {
    totalDiscount = Math.min(grossSubtotal, parseFloat(((grossSubtotal * Math.min(100, parsedVal)) / 100).toFixed(2)));
  } else if (discountType === 'flat') {
    totalDiscount = Math.min(grossSubtotal, parseFloat(parsedVal.toFixed(2)));
  } else if (discountType === 'comp') {
    totalDiscount = parseFloat(grossSubtotal.toFixed(2));
  }

  const netSubtotal = Math.max(0, parseFloat((grossSubtotal - totalDiscount).toFixed(2)));
  const billingConfig = getBillingConfig(db);
  const sessionTaxes = computeTaxesAndCharges(netSubtotal, primaryOrderType, billingConfig);

  let remainingDiscount = totalDiscount;
  let remainingTax = sessionTaxes.taxAmount;
  const updateStmt = db.prepare(`
    UPDATE orders
    SET status = 'billed',
        updated_at = datetime('now'),
        payment_method = ?,
        session_id = COALESCE(session_id, ?),
        subtotal_amount = ?,
        discount_type = ?,
        discount_value = ?,
        discount_amount = ?,
        discount_reason = ?,
        discount_approved_by = ?,
        coupon_code = ?,
        tax_amount = ?,
        tax_breakdown = ?,
        total_amount = ?
    WHERE id = ?
  `);

  orders.forEach((ord, idx) => {
    const ordSubtotal = ord.subtotal_amount > 0 ? ord.subtotal_amount : ord.total_amount;
    let ordDiscount = 0;
    if (totalDiscount > 0 && grossSubtotal > 0) {
      if (idx === orders.length - 1) {
        ordDiscount = parseFloat(Math.min(ordSubtotal, remainingDiscount).toFixed(2));
      } else {
        ordDiscount = parseFloat(Math.min(ordSubtotal, (ordSubtotal / grossSubtotal) * totalDiscount).toFixed(2));
        remainingDiscount = parseFloat((remainingDiscount - ordDiscount).toFixed(2));
      }
    }
    const ordNet = Math.max(0, parseFloat((ordSubtotal - ordDiscount).toFixed(2)));

    let ordTax = 0;
    if (sessionTaxes.taxAmount > 0 && netSubtotal > 0) {
      if (idx === orders.length - 1) {
        ordTax = parseFloat(Math.max(0, remainingTax).toFixed(2));
      } else {
        ordTax = parseFloat(((ordNet / netSubtotal) * sessionTaxes.taxAmount).toFixed(2));
        remainingTax = parseFloat((remainingTax - ordTax).toFixed(2));
      }
    }

    const ordGrandTotal = parseFloat((ordNet + ordTax).toFixed(2));
    const ordBreakdownJson = idx === 0 ? JSON.stringify(sessionTaxes.breakdown) : '[]';

    updateStmt.run(
      paymentMethod || 'Cash',
      sessionId,
      ordSubtotal,
      totalDiscount > 0 ? discountType : 'none',
      totalDiscount > 0 ? parsedVal : 0,
      ordDiscount,
      totalDiscount > 0 ? discountReason.trim() : '',
      totalDiscount > 0 ? approvedBy : '',
      totalDiscount > 0 ? (couponCode || '').trim() : '',
      ordTax,
      ordBreakdownJson,
      ordGrandTotal,
      ord.id
    );
  });

  return {
    subtotal: parseFloat(grossSubtotal.toFixed(2)),
    discountAmount: totalDiscount,
    taxAmount: sessionTaxes.taxAmount,
    taxBreakdown: sessionTaxes.breakdown,
    grandTotal: sessionTaxes.grandTotal
  };
};

const createOrder = (req, res) => {
  const {
    tableId,
    orderType = 'dine_in', // 'dine_in' | 'takeaway' | 'delivery'
    isOnline = false,
    onlinePlatform = '',
    platformCommissionRate,
    packagingCharge = 0,
    taxAmount = 0,
    taxRate = 0,
    customerName = '',
    customerPhone = '',
    customerAddress = '',
    items = [],
    notes = '',
    source = 'staff',
    waiterId = null
  } = req.body;
  // items: [{ menuItemId, quantity, specialNotes, price, costPrice }]

  const effectiveWaiterId = waiterId || (req.user?.role === 'waiter' ? req.user.id : null);

  try {
    const { features } = getLicenseConfig(db);
    if ((source === 'customer' || !req.headers.authorization) && features.qrMenu === false) {
      return res.status(403).json({
        success: false,
        code: 'FEATURE_DISABLED',
        message: 'QR Code Menu self-ordering is currently disabled by Super Admin.'
      });
    }
    if ((orderType === 'takeaway' || orderType === 'delivery' || Boolean(isOnline)) && features.onlineDelivery === false) {
      return res.status(403).json({
        success: false,
        code: 'FEATURE_DISABLED',
        message: 'Takeaway, Delivery, and Online ordering channels are disabled by Super Admin.'
      });
    }

    const itemIds = [...new Set(items.map(it => parseInt(it.menuItemId || it.menu_item_id || it.id, 10)).filter(Boolean))];
    if (itemIds.length === 0) {
      return res.status(400).json({
        success: false,
        code: 'MENU_ITEMS_STALE',
        message: 'Cart has no valid menu items. Please refresh the menu and add items again.'
      });
    }
    const itemPh = itemIds.map(() => '?').join(',');
    const validMenuRows = db.prepare(`SELECT id FROM menu_items WHERE id IN (${itemPh}) AND is_hidden = 0`).all(...itemIds);
    const validIdSet = new Set(validMenuRows.map(r => r.id));
    const missingItemIds = itemIds.filter(id => !validIdSet.has(id));
    if (missingItemIds.length > 0) {
      return res.status(400).json({
        success: false,
        code: 'MENU_ITEMS_STALE',
        missingItemIds,
        message: 'Some items in your cart were updated or removed from the menu. Outdated items have been flagged—please refresh your cart.'
      });
    }

    const blockedNonVeg = findBlockedNonVegItems(items);
    if (blockedNonVeg.length > 0) {
      return res.status(400).json({
        success: false,
        code: 'PURE_VEG_BLOCKED',
        message: `Pure Veg mode is enabled. Remove non-veg item(s): ${blockedNonVeg.map(i => i.name).join(', ')}`
      });
    }

    const maxRow = db.prepare('SELECT MAX(order_number) as max_num FROM orders WHERE is_hidden = 0').get();
    const orderNumber = (maxRow && maxRow.max_num) ? maxRow.max_num + 1 : 1;

    let effectiveTableId = tableId !== undefined && tableId !== null ? tableId : null;
    let effectiveTableNumber = 'Table';
    let mergedGroupIds = [];

    if (orderType === 'takeaway') {
      effectiveTableId = 9991;
      effectiveTableNumber = 'Takeaway';
    } else if (orderType === 'delivery') {
      effectiveTableId = 9992;
      effectiveTableNumber = 'Free Home Delivery';
    } else {
      if (!effectiveTableId) {
        return res.status(400).json({ success: false, code: 'TABLE_NOT_FOUND', message: 'Table ID is required for Dine-in orders.' });
      }
      // Route order to primary table if the requested table is merged (also resolves active slugs & checks non-deleted)
      const { primaryId, primaryTable, groupIds } = resolveMergedGroup(effectiveTableId);
      if (!primaryId || !primaryTable || Number(primaryTable.is_deleted) === 1) {
        return res.status(400).json({
          success: false,
          code: 'TABLE_NOT_FOUND',
          message: 'This dining table was removed or updated. Please re-scan the current table QR code.'
        });
      }
      effectiveTableId = primaryId;
      mergedGroupIds = groupIds.length > 0 ? groupIds : [effectiveTableId];
      effectiveTableNumber = primaryTable.table_number || `Table ${effectiveTableId}`;
    }

    // Generate unique session ID for takeaway/delivery or new sessions
    let sessionId = null;
    if (orderType === 'takeaway') {
      sessionId = `SESS-TKW-${Date.now()}`;
    } else if (orderType === 'delivery') {
      sessionId = `SESS-DEL-${Date.now()}`;
    }

    const insertOrder = db.prepare(`
      INSERT INTO orders (
        table_id, total_amount, subtotal_amount, packaging_charge, tax_amount, tax_breakdown,
        order_number, order_type,
        is_online, online_platform, platform_commission_rate, platform_commission_amount, platform_net_payout,
        customer_name, customer_phone, customer_address, session_id, source, waiter_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertOrderItem = db.prepare(`
      INSERT INTO order_items (order_id, menu_item_id, quantity, price, cost_price, special_notes)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const items_subtotal = parseFloat(items.reduce((sum, item) => sum + ((parseFloat(item.price) || 0) * (parseInt(item.quantity, 10) || 1)), 0).toFixed(2));
    const parsedPackaging = Math.max(0, parseFloat(packagingCharge) || 0);
    const parsedTaxAmt = Math.max(0, parseFloat(taxAmount) || 0);
    const parsedTaxRate = Math.max(0, parseFloat(taxRate) || 0);
    const breakdownEntries = [];
    if (parsedPackaging > 0) {
      breakdownEntries.push({ name: 'Packaging Charge', rate: 0, amount: parseFloat(parsedPackaging.toFixed(2)) });
    }
    if (parsedTaxAmt > 0) {
      breakdownEntries.push({ name: parsedTaxRate > 0 ? `Tax (${parsedTaxRate}%)` : 'Platform Tax', rate: parsedTaxRate, amount: parseFloat(parsedTaxAmt.toFixed(2)) });
    }
    const total_amount = parseFloat((items_subtotal + parsedPackaging + parsedTaxAmt).toFixed(2));
    let resolvedCommRate = 0;
    if (isOnline && onlinePlatform) {
      if (platformCommissionRate !== undefined && platformCommissionRate !== null && platformCommissionRate !== '') {
        const parsedRate = Number(platformCommissionRate);
        resolvedCommRate = Number.isFinite(parsedRate) ? Math.max(0, Math.min(100, parsedRate)) : 0;
      } else {
        const commMap = getBillingConfig(db).platformCommissions || {};
        const matchedKey = Object.keys(commMap).find((k) => String(onlinePlatform).toLowerCase().startsWith(k.toLowerCase()));
        resolvedCommRate = matchedKey ? Number(commMap[matchedKey] || 0) : 0;
      }
    }
    const platformCommissionAmount = isOnline && resolvedCommRate > 0
      ? parseFloat(((total_amount * resolvedCommRate) / 100).toFixed(2))
      : 0;
    const platformNetPayout = parseFloat(Math.max(0, total_amount - platformCommissionAmount).toFixed(2));

    let orderId;
    let createdKots = [];
    db.transaction(() => {
      const orderInfo = insertOrder.run(
        effectiveTableId,
        total_amount,
        items_subtotal,
        parsedPackaging,
        parsedTaxAmt,
        JSON.stringify(breakdownEntries),
        orderNumber,
        orderType,
        isOnline ? 1 : 0,
        onlinePlatform || '',
        resolvedCommRate,
        platformCommissionAmount,
        platformNetPayout,
        customerName || (orderType === 'dine_in' ? 'Guest' : ''),
        customerPhone || '',
        customerAddress || '',
        sessionId,
        source,
        effectiveWaiterId
      );
      orderId = orderInfo.lastInsertRowid;

      const itemIdStationPairs = [];
      for (const item of items) {
        const menuItemId = item.menuItemId || item.menu_item_id || item.id;
        const oi = insertOrderItem.run(
          orderId,
          menuItemId,
          item.quantity,
          item.price,
          item.costPrice || item.cost_price || 0,
          item.specialNotes || item.special_notes || ''
        );
        itemIdStationPairs.push({
          orderItemId: oi.lastInsertRowid,
          station: resolveItemStation(menuItemId)
        });
      }

      // Station-Based KOT Routing: create one KOT per kitchen/bar station
      createdKots = createStationKots({
        orderId,
        tableId: effectiveTableId,
        orderType,
        onlinePlatform,
        customerName,
        customerPhone,
        customerAddress,
        waiterId: effectiveWaiterId,
        itemIdStationPairs
      });

      // Update table occupancy only for dine-in tables (sync entire merged group)
      if (orderType === 'dine_in' && effectiveTableId !== 9991 && effectiveTableId !== 9992) {
        const idsToHold = mergedGroupIds.length > 0 ? mergedGroupIds : [effectiveTableId];
        const ph = idsToHold.map(() => '?').join(',');
        db.prepare(`UPDATE tables SET is_occupied = 1, status = 'hold' WHERE id IN (${ph})`).run(...idsToHold);
      }
    })();

    // Fetch each created station KOT and emit in real time
    const emittedKots = [];
    for (const ck of createdKots) {
      const kot = db.prepare('SELECT * FROM kot WHERE id = ?').get(ck.kotId);
      const ph = ck.orderItemIds.map(() => '?').join(',');
      kot.items = db.prepare(`
        SELECT oi.id, oi.quantity, oi.special_notes, oi.menu_item_id, m.name, m.is_veg
        FROM order_items oi
        JOIN menu_items m ON oi.menu_item_id = m.id
        WHERE oi.id IN (${ph}) AND (oi.is_cancelled = 0 OR oi.is_cancelled IS NULL)
      `).all(...ck.orderItemIds);

      kot.table_number = effectiveTableNumber;
      kot.tableNumber = effectiveTableNumber;
      kot.order_type = orderType;
      kot.is_online = isOnline ? 1 : 0;
      kot.online_platform = onlinePlatform || '';
      kot.customer_name = customerName;
      kot.customer_phone = customerPhone;
      kot.customer_address = customerAddress;
      emittedKots.push(kot);

      if (req.io) {
        req.io.of('/kitchen').to('kitchen:global').emit('kot:new', kot);
        req.io.of('/admin').to('admin:global').emit('kot:new', kot);
      }
    }

    if (req.io && orderType === 'dine_in' && effectiveTableId !== 9991 && effectiveTableId !== 9992) {
      const idsToHold = mergedGroupIds.length > 0 ? mergedGroupIds : [effectiveTableId];
      for (const gid of idsToHold) {
        req.io.of('/admin').emit('table:statusChanged', { tableId: gid, status: 'hold' });
        req.io.of('/waiter').emit('table:statusChanged', { tableId: gid, status: 'hold' });
        req.io.of('/customer').to(`table:${gid}`).emit('table:orderUpdated', { orderId, tableId: effectiveTableId });
      }
    }

    res.json({
      success: true,
      data: {
        orderId,
        orderNumber,
        order_number: orderNumber,
        kot_number: emittedKots.map(k => k.kot_number).join(', '),
        sessionId,
        tableId: effectiveTableId,
        tableNumber: effectiveTableNumber,
        kots: emittedKots.map(k => ({ id: k.id, kot_number: k.kot_number, station: k.station }))
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getOrders = (req, res) => {
  const orders = db.prepare(`
    SELECT o.*,
      CASE
        WHEN o.order_type = 'takeaway' THEN 'Takeaway'
        WHEN o.order_type = 'delivery' THEN 'Free Home Delivery'
        WHEN t.is_deleted = 1 THEN COALESCE(t.table_number, 'Table ' || o.table_id) || ' (Deleted)'
        ELSE COALESCE(t.table_number, 'Table ' || o.table_id)
      END as table_number,
      (SELECT GROUP_CONCAT(k2.kot_number, ', ') FROM kot k2 WHERE k2.order_id = o.id) as kot_number,
      (SELECT k2.status FROM kot k2 WHERE k2.order_id = o.id ORDER BY CASE k2.status WHEN 'received' THEN 1 WHEN 'accepted' THEN 2 WHEN 'preparing' THEN 3 WHEN 'ready' THEN 4 ELSE 5 END ASC LIMIT 1) as kot_status
    FROM orders o
    LEFT JOIN tables t ON o.table_id = t.id
    WHERE o.is_hidden = 0
    ORDER BY o.placed_at DESC
  `).all();
  res.json({ success: true, data: orders });
};

// ── Session Wise Grouping ─────────────────────────────────────────────────────
const getSessions = (req, res) => {
  try {
    const orders = db.prepare(`
      SELECT o.*,
        CASE
          WHEN o.order_type = 'takeaway' THEN 'Takeaway'
          WHEN o.order_type = 'delivery' THEN 'Free Home Delivery'
          WHEN t.is_deleted = 1 THEN COALESCE(t.table_number, 'Table ' || o.table_id) || ' (Deleted)'
          ELSE COALESCE(t.table_number, 'Table ' || o.table_id)
        END as table_number,
        (SELECT GROUP_CONCAT(k2.kot_number, ', ') FROM kot k2 WHERE k2.order_id = o.id) as kot_number,
        (SELECT k2.status FROM kot k2 WHERE k2.order_id = o.id ORDER BY CASE k2.status WHEN 'received' THEN 1 WHEN 'accepted' THEN 2 WHEN 'preparing' THEN 3 WHEN 'ready' THEN 4 ELSE 5 END ASC LIMIT 1) as kot_status
      FROM orders o
      LEFT JOIN tables t ON o.table_id = t.id
      WHERE o.is_hidden = 0
      ORDER BY o.placed_at DESC
    `).all();

    // Fetch items for all orders
    const allItems = db.prepare(`
      SELECT oi.*, m.name, m.is_veg, m.category
      FROM order_items oi
      JOIN menu_items m ON oi.menu_item_id = m.id
    `).all();

    const itemsByOrder = {};
    for (const item of allItems) {
      if (!itemsByOrder[item.order_id]) itemsByOrder[item.order_id] = [];
      itemsByOrder[item.order_id].push(item);
    }

    // Group orders into sessions
    const sessionMap = new Map();

    for (const order of orders) {
      order.items = itemsByOrder[order.id] || [];

      // Determine session grouping key
      let sessionKey;
      if (order.session_id) {
        sessionKey = order.session_id;
      } else if (order.status === 'billed') {
        sessionKey = `SESS-${order.table_id}-${order.updated_at.replace(/[^0-9]/g, '')}`;
      } else {
        // Active orders:
        if (order.order_type === 'takeaway' || order.order_type === 'delivery') {
          sessionKey = `ACTIVE-${order.order_type.toUpperCase()}-${order.id}`;
        } else {
          sessionKey = `ACTIVE-TBL-${order.table_id}`;
        }
      }

      if (!sessionMap.has(sessionKey)) {
        sessionMap.set(sessionKey, {
          sessionId: sessionKey,
          tableId: order.table_id,
          tableNumber: order.table_number,
          orderType: order.order_type || 'dine_in',
          isOnline: order.is_online === 1,
          onlinePlatform: order.online_platform || '',
          customerName: order.customer_name || '',
          customerPhone: order.customer_phone || '',
          customerAddress: order.customer_address || '',
          status: order.status === 'billed' ? 'billed' : 'active',
          paymentMethod: order.payment_method || (order.status === 'billed' ? 'Cash' : 'Unpaid'),
          firstPlacedAt: order.placed_at,
          lastUpdatedAt: order.updated_at,
          orderCount: 0,
          orderIds: [],
          orderNumbers: [],
          totalAmount: 0,
          orders: [],
          consolidatedItemsMap: {}
        });
      }

      const session = sessionMap.get(sessionKey);
      session.orderCount += 1;
      session.orderIds.push(order.id);
      if (order.order_number) session.orderNumbers.push(order.order_number);
      session.totalAmount += order.total_amount;
      session.orders.push(order);

      // Track timings
      if (new Date(order.placed_at) < new Date(session.firstPlacedAt)) {
        session.firstPlacedAt = order.placed_at;
      }
      if (new Date(order.updated_at) > new Date(session.lastUpdatedAt)) {
        session.lastUpdatedAt = order.updated_at;
      }

      // Consolidate items
      for (const it of order.items) {
        const itemKey = `${it.name}_${it.special_notes || ''}`;
        if (!session.consolidatedItemsMap[itemKey]) {
          session.consolidatedItemsMap[itemKey] = {
            menuItemId: it.menu_item_id,
            name: it.name,
            is_veg: it.is_veg,
            special_notes: it.special_notes,
            price: it.price,
            quantity: 0,
            total: 0
          };
        }
        session.consolidatedItemsMap[itemKey].quantity += it.quantity;
        session.consolidatedItemsMap[itemKey].total += (it.price * it.quantity);
      }
    }

    // Convert map to array and format items
    const sessions = Array.from(sessionMap.values()).map(sess => {
      sess.items = Object.values(sess.consolidatedItemsMap);
      delete sess.consolidatedItemsMap;
      return sess;
    });

    // Sort by most recent placed_at descending
    sessions.sort((a, b) => new Date(b.firstPlacedAt) - new Date(a.firstPlacedAt));

    res.json({ success: true, data: sessions });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getOrderById = (req, res) => {
  const { id } = req.params;
  const order = db.prepare(`
    SELECT o.*,
      CASE
        WHEN o.order_type = 'takeaway' THEN 'Takeaway'
        WHEN o.order_type = 'delivery' THEN 'Free Home Delivery'
        WHEN t.is_deleted = 1 THEN COALESCE(t.table_number, 'Table ' || o.table_id) || ' (Deleted)'
        ELSE COALESCE(t.table_number, 'Table ' || o.table_id)
      END as table_number
    FROM orders o
    LEFT JOIN tables t ON o.table_id = t.id
    WHERE o.id = ?
  `).get(id);

  if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

  order.items = db.prepare(`
    SELECT oi.*, m.name, m.is_veg 
    FROM order_items oi 
    JOIN menu_items m ON oi.menu_item_id = m.id 
    WHERE oi.order_id = ?
  `).all(id);

  const kot = db.prepare('SELECT status, kot_number FROM kot WHERE order_id = ?').get(id);
  if (kot) {
    order.kot_status = kot.status;
    order.kot_number = kot.kot_number;
  }

  res.json({ success: true, data: order });
};

const updateOrderStatus = (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, id);
  res.json({ success: true });
};

const generateBill = (req, res) => {
  const { id } = req.params;

  try {
    const order = db.prepare('SELECT table_id, order_type FROM orders WHERE id = ?').get(id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    db.transaction(() => {
      db.prepare("UPDATE orders SET status = 'billed', updated_at = datetime('now') WHERE id = ?").run(id);
      if (order.order_type === 'dine_in' && order.table_id !== 9991 && order.table_id !== 9992) {
        db.prepare('UPDATE tables SET is_occupied = 0, status = \'free\' WHERE id = ?').run(order.table_id);
      }
    })();

    if (req.io && order.order_type === 'dine_in' && order.table_id !== 9991 && order.table_id !== 9992) {
      req.io.of('/admin').emit('table:statusChanged', { tableId: order.table_id, status: 'free' });
      req.io.of('/waiter').emit('table:statusChanged', { tableId: order.table_id, status: 'free' });
    }

    res.json({ success: true, message: 'Bill generated successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const requestBill = (req, res) => {
  const { id } = req.params;
  const order = db.prepare(`
    SELECT o.table_id,
      CASE
        WHEN o.order_type = 'takeaway' THEN 'Takeaway'
        WHEN o.order_type = 'delivery' THEN 'Free Home Delivery'
        WHEN t.is_deleted = 1 THEN COALESCE(t.table_number, 'Table ' || o.table_id) || ' (Deleted)'
        ELSE COALESCE(t.table_number, 'Table ' || o.table_id)
      END as table_number
    FROM orders o
    LEFT JOIN tables t ON o.table_id = t.id
    WHERE o.id = ?
  `).get(id);
  if (!order) return res.status(404).json({ success: false });

  if (req.io) {
    req.io.of('/admin').emit('notification:bill_request', { tableNumber: order.table_number, tableId: order.table_id, orderId: id });
  }
  res.json({ success: true });
};

const requestBillByTable = (req, res) => {
  const { tableId } = req.params;
  const { primaryId, primaryTable } = resolveMergedGroup(tableId);
  if (!primaryTable) return res.status(404).json({ success: false });

  if (req.io) {
    req.io.of('/admin').emit('notification:bill_request', { tableNumber: primaryTable.table_number, tableId: primaryId });
  }
  res.json({ success: true });
};

// ── Billing: Get all un-billed orders for a table (resolves to merged group) ──
const getBillingForTable = (req, res) => {
  const { tableId } = req.params;
  const rawTableId = String(tableId || '').trim();
  const isNumeric = /^\d+$/.test(rawTableId);
  const parsedTableId = isNumeric ? parseInt(rawTableId, 10) : null;
  const isSystemChannel = parsedTableId === 9991 || parsedTableId === 9992;
  const { primaryId, groupIds } = isSystemChannel
    ? { primaryId: parsedTableId, groupIds: [parsedTableId] }
    : resolveMergedGroup(rawTableId);
  const targetIds = groupIds.length > 0 ? groupIds : (parsedTableId ? [parsedTableId] : []);
  if (targetIds.length === 0) {
    return res.json({
      success: true,
      data: { orders: [], subtotal: 0, taxAmount: 0, taxBreakdown: [], grandTotal: 0, billingConfig: getBillingConfig(db) }
    });
  }
  const ph = targetIds.map(() => '?').join(',');

  // Find the time of the last billing event for this table/group
  const lastBill = db.prepare(`
    SELECT MAX(updated_at) as last_billed
    FROM orders
    WHERE table_id IN (${ph}) AND status = 'billed'
  `).get(...targetIds);

  let orders;
  if (lastBill && lastBill.last_billed && !isSystemChannel) {
    orders = db.prepare(`
      SELECT o.*,
      CASE
          WHEN o.order_type = 'takeaway' THEN 'Takeaway'
          WHEN o.order_type = 'delivery' THEN 'Free Home Delivery'
          WHEN t.is_deleted = 1 THEN COALESCE(t.table_number, 'Table ' || o.table_id) || ' (Deleted)'
          ELSE COALESCE(t.table_number, 'Table ' || o.table_id)
      END as table_number,
      (SELECT k2.status FROM kot k2 WHERE k2.order_id = o.id ORDER BY CASE k2.status WHEN 'received' THEN 1 WHEN 'accepted' THEN 2 WHEN 'preparing' THEN 3 WHEN 'ready' THEN 4 ELSE 5 END ASC LIMIT 1) as kot_status
      FROM orders o
      LEFT JOIN tables t ON o.table_id = t.id
      WHERE o.table_id IN (${ph}) AND o.status != 'billed' AND o.placed_at > ?
      ORDER BY o.placed_at ASC
    `).all(...targetIds, lastBill.last_billed);
  } else {
    orders = db.prepare(`
      SELECT o.*,
        CASE
          WHEN o.order_type = 'takeaway' THEN 'Takeaway'
          WHEN o.order_type = 'delivery' THEN 'Free Home Delivery'
          WHEN t.is_deleted = 1 THEN COALESCE(t.table_number, 'Table ' || o.table_id) || ' (Deleted)'
          ELSE COALESCE(t.table_number, 'Table ' || o.table_id)
        END as table_number,
        (SELECT k2.status FROM kot k2 WHERE k2.order_id = o.id ORDER BY CASE k2.status WHEN 'received' THEN 1 WHEN 'accepted' THEN 2 WHEN 'preparing' THEN 3 WHEN 'ready' THEN 4 ELSE 5 END ASC LIMIT 1) as kot_status
      FROM orders o
      LEFT JOIN tables t ON o.table_id = t.id
      WHERE o.table_id IN (${ph}) AND o.status != 'billed'
      ORDER BY o.placed_at ASC
    `).all(...targetIds);
  }

  // Attach items and KOT numbers to each order
  for (const order of orders) {
    order.items = db.prepare(`
      SELECT oi.*, m.name, m.is_veg 
      FROM order_items oi 
      JOIN menu_items m ON oi.menu_item_id = m.id 
      WHERE oi.order_id = ? AND COALESCE(oi.is_cancelled, 0) = 0
    `).all(order.id);
    order.kot_numbers = db.prepare('SELECT kot_number FROM kot WHERE order_id = ? ORDER BY id ASC').all(order.id).map(k => k.kot_number);
  }

  const subtotal = parseFloat(orders.reduce((sum, o) => sum + o.total_amount, 0).toFixed(2));
  const billingConfig = getBillingConfig(db);
  const effectiveOrderType = orders[0]?.order_type || (parsedTableId === 9991 ? 'takeaway' : parsedTableId === 9992 ? 'delivery' : 'dine_in');
  const taxEstimate = computeTaxesAndCharges(subtotal, effectiveOrderType, billingConfig);
  res.json({
    success: true,
    data: {
      orders,
      subtotal,
      taxAmount: taxEstimate.taxAmount,
      taxBreakdown: taxEstimate.breakdown,
      grandTotal: taxEstimate.grandTotal,
      billingConfig
    }
  });
};

// ── Billing: Bill the entire table / merged group ─────────────────────────────
const generateTableBill = (req, res) => {
  const { tableId } = req.params;
  const {
    payment_method,
    discountType = 'none',
    discountValue = 0,
    discountReason = '',
    couponCode = ''
  } = req.body;

  if (discountType !== 'none' && Number(discountValue) > 0 && (!discountReason || !discountReason.trim())) {
    return res.status(400).json({ success: false, message: 'A reason is required when applying a discount or comp.' });
  }
  if (discountType === 'comp' && (!discountReason || !discountReason.trim())) {
    return res.status(400).json({ success: false, message: 'A reason is required for Owner Comp.' });
  }

  try {
    const parsedTableId = parseInt(tableId);
    const isSystemChannel = parsedTableId === 9991 || parsedTableId === 9992;
    const { primaryId, groupIds } = isSystemChannel
      ? { primaryId: parsedTableId, groupIds: [parsedTableId] }
      : resolveMergedGroup(parsedTableId);
    const targetIds = groupIds.length > 0 ? groupIds : [primaryId];
    const ph = targetIds.map(() => '?').join(',');

    const dateSlug = new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14);
    const sessionId = `SESS-${primaryId}-${dateSlug}`;
    const approvedBy = req.user?.email || req.user?.name || 'Admin';

    let settleSummary = { subtotal: 0, discountAmount: 0, grandTotal: 0 };

    db.transaction(() => {
      const pendingOrders = db.prepare(
        `SELECT id FROM orders WHERE table_id IN (${ph}) AND status != 'billed'`
      ).all(...targetIds);

      if (pendingOrders.length === 0) {
        const err = new Error('No pending unbilled orders found for this table.');
        err.statusCode = 409;
        throw err;
      }

      settleSummary = applyDiscountsAndSettleOrders({
        orderIds: pendingOrders.map(o => o.id),
        discountType,
        discountValue,
        discountReason,
        couponCode,
        approvedBy,
        paymentMethod: payment_method || 'Cash',
        sessionId
      });

      if (!isSystemChannel) {
        db.prepare(`UPDATE tables SET is_occupied = 0, status = 'free' WHERE id IN (${ph})`).run(...targetIds);
      }
    })();

    if (req.io) {
      if (!isSystemChannel) {
        for (const gid of targetIds) {
          req.io.of('/admin').emit('table:statusChanged', { tableId: gid, status: 'free' });
          req.io.of('/waiter').emit('table:statusChanged', { tableId: gid, status: 'free' });
          req.io.of('/customer').to(`table:${gid}`).emit('order:billed', { tableId: primaryId, sessionId });
        }
      }
      req.io.of('/admin').emit('order:billed', { tableId: primaryId, sessionId });
    }

    res.json({ success: true, sessionId, ...settleSummary });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

// ── Billing: Bill a single order (useful for Takeaway & Home Delivery) ─────────
const billSingleOrder = (req, res) => {
  const { id } = req.params;
  const {
    payment_method,
    discountType = 'none',
    discountValue = 0,
    discountReason = '',
    couponCode = ''
  } = req.body;

  if (discountType !== 'none' && Number(discountValue) > 0 && (!discountReason || !discountReason.trim())) {
    return res.status(400).json({ success: false, message: 'A reason is required when applying a discount or comp.' });
  }
  if (discountType === 'comp' && (!discountReason || !discountReason.trim())) {
    return res.status(400).json({ success: false, message: 'A reason is required for Owner Comp.' });
  }

  try {
    const order = db.prepare('SELECT id, table_id, order_type, session_id FROM orders WHERE id = ?').get(id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    const dateSlug = new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14);
    const sessionId = order.session_id || `SESS-${order.order_type.toUpperCase()}-${dateSlug}`;
    const approvedBy = req.user?.email || req.user?.name || 'Admin';

    let settleSummary = { subtotal: 0, discountAmount: 0, grandTotal: 0 };

    db.transaction(() => {
      settleSummary = applyDiscountsAndSettleOrders({
        orderIds: [order.id],
        discountType,
        discountValue,
        discountReason,
        couponCode,
        approvedBy,
        paymentMethod: payment_method || 'Cash',
        sessionId
      });

      if (order.order_type === 'dine_in' && order.table_id !== 9991 && order.table_id !== 9992) {
        const { groupIds } = resolveMergedGroup(order.table_id);
        const ids = groupIds.length > 0 ? groupIds : [order.table_id];
        const ph = ids.map(() => '?').join(',');
        const remaining = db.prepare(`SELECT count(*) as count FROM orders WHERE table_id IN (${ph}) AND status != 'billed'`).get(...ids);
        if (remaining.count === 0) {
          db.prepare(`UPDATE tables SET is_occupied = 0, status = 'free' WHERE id IN (${ph})`).run(...ids);
        }
      }
    })();

    if (req.io) {
      req.io.of('/admin').emit('order:billed', { orderId: id, sessionId });
      if (order.order_type === 'dine_in' && order.table_id !== 9991 && order.table_id !== 9992) {
        const { groupIds } = resolveMergedGroup(order.table_id);
        const ids = groupIds.length > 0 ? groupIds : [order.table_id];
        const ph = ids.map(() => '?').join(',');
        const remaining = db.prepare(`SELECT count(*) as count FROM orders WHERE table_id IN (${ph}) AND status != 'billed'`).get(...ids);
        if (remaining.count === 0) {
          for (const gid of ids) {
            req.io.of('/admin').emit('table:statusChanged', { tableId: gid, status: 'free' });
            req.io.of('/waiter').emit('table:statusChanged', { tableId: gid, status: 'free' });
            req.io.of('/customer').to(`table:${gid}`).emit('order:billed', { orderId: id, sessionId });
          }
        }
      }
    }

    res.json({ success: true, sessionId, ...settleSummary });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

const clearOrderHistory = (req, res) => {
  try {
    db.transaction(() => {
      // Find billed orders
      const billedOrders = db.prepare("SELECT id FROM orders WHERE status = 'billed'").all();
      if (billedOrders.length > 0) {
        const billedIds = billedOrders.map(o => o.id);
        const placeholders = billedIds.map(() => '?').join(',');

        // Delete associated KOTs and Order Items first (to respect foreign keys)
        db.prepare(`DELETE FROM kot_items WHERE kot_id IN (SELECT id FROM kot WHERE order_id IN(${placeholders}))`).run(...billedIds);
        db.prepare(`DELETE FROM order_item_cancellations WHERE order_id IN(${placeholders})`).run(...billedIds);
        db.prepare(`DELETE FROM kot WHERE order_id IN(${placeholders})`).run(...billedIds);
        db.prepare(`DELETE FROM order_items WHERE order_id IN(${placeholders})`).run(...billedIds);

        // Delete the billed orders
        db.prepare("DELETE FROM orders WHERE status = 'billed'").run();
      }

      // Reset sequences if tables are empty
      const ordersCount = db.prepare("SELECT COUNT(*) as count FROM orders").get().count;
      if (ordersCount === 0) {
        db.prepare("DELETE FROM sqlite_sequence WHERE name='orders'").run();
        db.prepare("DELETE FROM sqlite_sequence WHERE name='order_items'").run();
        db.prepare("DELETE FROM sqlite_sequence WHERE name='kot'").run();
      }
    })();
    res.json({ success: true, message: 'Order history fully cleared' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const clearKotHistory = (req, res) => {
  try {
    db.transaction(() => {
      const servedKots = db.prepare("SELECT id FROM kot WHERE status = 'served'").all();
      if (servedKots.length > 0) {
        const kotIds = servedKots.map(k => k.id);
        const placeholders = kotIds.map(() => '?').join(',');
        db.prepare(`DELETE FROM kot_items WHERE kot_id IN(${placeholders})`).run(...kotIds);
      }
      db.prepare("DELETE FROM kot WHERE status = 'served'").run();
      const kotCount = db.prepare("SELECT COUNT(*) as count FROM kot").get().count;
      if (kotCount === 0) {
        db.prepare("DELETE FROM sqlite_sequence WHERE name='kot'").run();
      }
    })();
    res.json({ success: true, message: 'KOT history fully cleared' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── Billing: Get all pending billable targets (occupied/hold tables + unbilled takeaway/delivery)
const getPendingBills = (req, res) => {
  try {
    const tables = db.prepare(`
      SELECT t.id, t.table_number,
        (SELECT COUNT(*) FROM orders o WHERE o.table_id = t.id AND o.status != 'billed') as order_count,
        (SELECT COALESCE(SUM(o.total_amount), 0) FROM orders o WHERE o.table_id = t.id AND o.status != 'billed') as total_amount
      FROM tables t
      WHERE t.status IN ('occupied', 'hold')
        AND t.merged_with_id IS NULL
        AND t.id NOT IN (9991, 9992)
        AND COALESCE(t.is_deleted, 0) = 0
      ORDER BY t.table_number ASC
    `).all();

    const directOrders = db.prepare(`
      SELECT o.*,
        CASE
          WHEN o.order_type = 'takeaway' THEN 'Takeaway'
          WHEN o.order_type = 'delivery' THEN 'Free Home Delivery'
          WHEN t.is_deleted = 1 THEN COALESCE(t.table_number, 'Table ' || o.table_id) || ' (Deleted)'
          ELSE COALESCE(t.table_number, 'Table ' || o.table_id)
        END as table_number,
        (SELECT k2.status FROM kot k2 WHERE k2.order_id = o.id ORDER BY CASE k2.status WHEN 'received' THEN 1 WHEN 'accepted' THEN 2 WHEN 'preparing' THEN 3 WHEN 'ready' THEN 4 ELSE 5 END ASC LIMIT 1) as kot_status
      FROM orders o
      LEFT JOIN tables t ON o.table_id = t.id
      WHERE o.order_type IN ('takeaway', 'delivery') AND o.status != 'billed'
      ORDER BY o.placed_at DESC
    `).all();

    for (const ord of directOrders) {
      ord.items = db.prepare(`
        SELECT oi.*, m.name, m.is_veg
        FROM order_items oi
        JOIN menu_items m ON oi.menu_item_id = m.id
        WHERE oi.order_id = ?
      `).all(ord.id);
    }

    res.json({
      success: true,
      data: {
        tables,
        directOrders
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── Add items to existing order (incremental KOT) ────────────────────────────
const addItemsToOrder = (req, res) => {
  const { id } = req.params;
  const { items = [] } = req.body;

  if (!items.length) {
    return res.status(400).json({ success: false, message: 'No items provided.' });
  }

  try {
    const { features } = getLicenseConfig(db);
    if ((source === 'customer' || !req.headers.authorization) && features.qrMenu === false) {
      return res.status(403).json({
        success: false,
        code: 'FEATURE_DISABLED',
        message: 'QR Code Menu self-ordering is currently disabled by Super Admin.'
      });
    }
    if ((orderType === 'takeaway' || orderType === 'delivery' || Boolean(isOnline)) && features.onlineDelivery === false) {
      return res.status(403).json({
        success: false,
        code: 'FEATURE_DISABLED',
        message: 'Takeaway, Delivery, and Online ordering channels are disabled by Super Admin.'
      });
    }

    const blockedNonVeg = findBlockedNonVegItems(items);
    if (blockedNonVeg.length > 0) {
      return res.status(400).json({
        success: false,
        code: 'PURE_VEG_BLOCKED',
        message: `Pure Veg mode is enabled. Remove non-veg item(s): ${blockedNonVeg.map(i => i.name).join(', ')}`
      });
    }

    const order = db.prepare(`
      SELECT o.*,
        CASE
          WHEN o.order_type = 'takeaway' THEN 'Takeaway'
          WHEN o.order_type = 'delivery' THEN 'Free Home Delivery'
          WHEN t.is_deleted = 1 THEN COALESCE(t.table_number, 'Table ' || o.table_id) || ' (Deleted)'
          ELSE COALESCE(t.table_number, 'Table ' || o.table_id)
        END as table_number
      FROM orders o
      LEFT JOIN tables t ON o.table_id = t.id
      WHERE o.id = ?
    `).get(id);

    if (!order) return res.status(404).json({ success: false, message: 'Order not found.' });
    if (order.status === 'billed') {
      return res.status(409).json({ success: false, message: 'Cannot add items to a billed order.' });
    }

    const insertOrderItem = db.prepare(`
      INSERT INTO order_items (order_id, menu_item_id, quantity, price, cost_price, special_notes)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const addedAmount = items.reduce((sum, item) => sum + (item.price * item.quantity), 0);

    let createdKots = [];
    const newOrderItemIds = [];

    db.transaction(() => {
      const itemIdStationPairs = [];
      // Insert new order items
      for (const item of items) {
        const menuItemId = item.menuItemId || item.menu_item_id;
        const oi = insertOrderItem.run(
          id,
          menuItemId,
          item.quantity,
          item.price,
          item.costPrice || item.cost_price || 0,
          item.specialNotes || item.special_notes || ''
        );
        newOrderItemIds.push(oi.lastInsertRowid);
        itemIdStationPairs.push({
          orderItemId: oi.lastInsertRowid,
          station: resolveItemStation(menuItemId)
        });
      }

      // Update order total & subtotal
      db.prepare("UPDATE orders SET total_amount = total_amount + ?, subtotal_amount = COALESCE(NULLIF(subtotal_amount, 0), total_amount) + ?, updated_at = datetime('now') WHERE id = ?")
        .run(addedAmount, addedAmount, id);

      // Station-Based KOT Routing for incremental items
      createdKots = createStationKots({
        orderId: id,
        tableId: order.table_id,
        orderType: order.order_type,
        onlinePlatform: order.online_platform,
        customerName: order.customer_name,
        customerPhone: order.customer_phone,
        customerAddress: order.customer_address,
        waiterId: order.waiter_id,
        itemIdStationPairs
      });
    })();

    const emittedKots = [];
    for (const ck of createdKots) {
      const kot = db.prepare('SELECT * FROM kot WHERE id = ?').get(ck.kotId);
      kot.items = db.prepare(`
        SELECT oi.id, oi.quantity, oi.special_notes, oi.menu_item_id, m.name, m.is_veg
        FROM order_items oi
        JOIN menu_items m ON oi.menu_item_id = m.id
        WHERE oi.id IN (${ck.orderItemIds.map(() => '?').join(',')})
      `).all(...ck.orderItemIds);
      kot.table_number = order.table_number;
      kot.tableNumber = order.table_number;
      emittedKots.push(kot);

      if (req.io) {
        req.io.of('/kitchen').to('kitchen:global').emit('kot:new', kot);
        req.io.of('/admin').to('admin:global').emit('kot:new', kot);
      }
    }

    if (req.io && order.table_id) {
      req.io.of('/customer').to(`table:${order.table_id}`).emit('table:orderUpdated', { orderId: id, tableId: order.table_id });
    }

    res.json({
      success: true,
      data: {
        kotId: emittedKots[0]?.id,
        kotNumber: emittedKots.map(k => k.kot_number).join(', '),
        kots: emittedKots.map(k => ({ id: k.id, kot_number: k.kot_number, station: k.station }))
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── Cancel order item ─────────────────────────────────────────────────────────
const cancelOrderItem = (req, res) => {
  const { id } = req.params;
  const { reason, cancelledById, cancelledByRole, cancelledByName = '' } = req.body;

  if (!reason) return res.status(400).json({ success: false, message: 'reason is required.' });

  try {
    const orderItem = db.prepare(`
      SELECT oi.*, m.name as menu_item_name
      FROM order_items oi
      JOIN menu_items m ON oi.menu_item_id = m.id
      WHERE oi.id = ?
    `).get(id);

    if (!orderItem) return res.status(404).json({ success: false, message: 'Order item not found.' });
    if (orderItem.is_cancelled) return res.status(409).json({ success: false, message: 'Item is already cancelled.' });

    let updatedTotal = 0;
    let orderTableId = null;

    db.transaction(() => {
      db.prepare(`
        UPDATE order_items
        SET is_cancelled = 1,
            cancelled_at = datetime('now'),
            cancelled_reason = ?,
            cancelled_by_id = ?,
            cancelled_by_role = ?
        WHERE id = ?
      `).run(reason, cancelledById || null, cancelledByRole || null, id);

      db.prepare(`
        INSERT INTO order_item_cancellations
          (order_id, order_item_id, menu_item_name, quantity, reason, cancelled_by_id, cancelled_by_name, cancelled_by_role)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        orderItem.order_id,
        orderItem.id,
        orderItem.menu_item_name,
        orderItem.quantity,
        reason,
        cancelledById || 0,
        cancelledByName,
        cancelledByRole || ''
      );

      // Recalculate order totals excluding cancelled items
      const sumRow = db.prepare(`
        SELECT COALESCE(SUM(price * quantity), 0) as total
        FROM order_items
        WHERE order_id = ? AND COALESCE(is_cancelled, 0) = 0
      `).get(orderItem.order_id);
      updatedTotal = parseFloat((sumRow?.total || 0).toFixed(2));
      db.prepare(`
        UPDATE orders
        SET total_amount = ?, subtotal_amount = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(updatedTotal, updatedTotal, orderItem.order_id);

      const ordRow = db.prepare('SELECT table_id FROM orders WHERE id = ?').get(orderItem.order_id);
      orderTableId = ordRow ? ordRow.table_id : null;
    })();

    if (req.io) {
      req.io.of('/admin').emit('order:itemCancelled', {
        orderItemId: parseInt(id),
        orderId: orderItem.order_id,
        reason,
        updatedTotal
      });
      if (orderTableId) {
        req.io.of('/customer').to(`table:${orderTableId}`).emit('table:orderUpdated', {
          tableId: orderTableId,
          orderId: orderItem.order_id,
          updatedTotal
        });
      }
    }

    res.json({ success: true, updatedTotal });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── Cancellation log ──────────────────────────────────────────────────────────
const getCancellationLog = (req, res) => {
  const { start, end, tableId, cancelledById } = req.query;

  let query = `
    SELECT c.*,
      o.order_number,
      o.table_id,
      CASE 
        WHEN t.is_deleted = 1 THEN COALESCE(t.table_number, 'Table ' || o.table_id) || ' (Deleted)' 
        ELSE COALESCE(t.table_number, 'Table ' || o.table_id) 
      END as table_number
    FROM order_item_cancellations c
    JOIN orders o ON c.order_id = o.id
    LEFT JOIN tables t ON o.table_id = t.id
    WHERE 1=1
  `;
  const params = [];

  if (start) {
    query += ` AND c.cancelled_at >= ?`;
    params.push(start);
  }
  if (end) {
    query += ` AND c.cancelled_at < datetime(?, '+1 day')`;
    params.push(end);
  }
  if (tableId) {
    query += ` AND o.table_id = ?`;
    params.push(parseInt(tableId));
  }
  if (cancelledById) {
    query += ` AND c.cancelled_by_id = ?`;
    params.push(parseInt(cancelledById));
  }

  query += ` ORDER BY c.cancelled_at DESC LIMIT 200`;

  try {
    const rows = db.prepare(query).all(...params);
    res.json({ success: true, data: rows });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── Complimentary Item Toggle (Admin/Manager Controlled) ──────────────────────
const toggleComplimentaryItem = (req, res) => {
  const { id } = req.params;
  const { isComplimentary, reason = '' } = req.body;
  const markComp = Boolean(isComplimentary);

  if (markComp && (!reason || !reason.trim())) {
    return res.status(400).json({ success: false, message: 'A mandatory reason is required to mark an item complimentary.' });
  }

  try {
    const oi = db.prepare('SELECT * FROM order_items WHERE id = ?').get(id);
    if (!oi) return res.status(404).json({ success: false, message: 'Order item not found.' });
    if (oi.is_cancelled) return res.status(409).json({ success: false, message: 'Cannot modify a cancelled item.' });

    const approvedBy = req.user?.email || req.user?.name || 'Admin';

    db.transaction(() => {
      if (markComp) {
        const origPrice = oi.original_price != null ? oi.original_price : oi.price;
        db.prepare(`
          UPDATE order_items
          SET is_complimentary = 1,
              original_price = ?,
              price = 0,
              comp_reason = ?,
              comp_approved_by = ?
          WHERE id = ?
        `).run(origPrice, reason.trim(), approvedBy, id);
      } else {
        const restoredPrice = oi.original_price != null ? oi.original_price : oi.price;
        db.prepare(`
          UPDATE order_items
          SET is_complimentary = 0,
              price = ?,
              comp_reason = '',
              comp_approved_by = ''
          WHERE id = ?
        `).run(restoredPrice, id);
      }

      // Recalculate order total & subtotal
      const sumRow = db.prepare(`
        SELECT COALESCE(SUM(price * quantity), 0) as new_total
        FROM order_items
        WHERE order_id = ? AND COALESCE(is_cancelled, 0) = 0
      `).get(oi.order_id);

      db.prepare("UPDATE orders SET total_amount = ?, subtotal_amount = ?, updated_at = datetime('now') WHERE id = ?")
        .run(sumRow.new_total, sumRow.new_total, oi.order_id);
    })();

    res.json({ success: true, message: markComp ? 'Item marked complimentary.' : 'Complimentary status reverted.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = {
  createOrder,
  getOrders,
  getSessions,
  getOrderById,
  updateOrderStatus,
  generateBill,
  generateTableBill,
  billSingleOrder,
  requestBill,
  requestBillByTable,
  getBillingForTable,
  getPendingBills,
  clearOrderHistory,
  clearKotHistory,
  addItemsToOrder,
  cancelOrderItem,
  toggleComplimentaryItem,
  getCancellationLog,
};
