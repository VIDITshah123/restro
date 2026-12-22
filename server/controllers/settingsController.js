const db = require('../db');
const {
  getBillingConfig,
  validateAndNormalizeCharges,
  validateAndNormalizeCustomThemes,
  validateAndNormalizeHiddenPresets,
  validateAndNormalizePresetOverrides,
  normalizeTimeHHMM,
  VALID_MENU_THEMES,
  VALID_DIETARY_MODES
} = require('../utils/taxConfig');
const { getNonVegDishCount, getLicenseConfig, getUsageCounts, getCostPriceStatus } = require('../utils/restaurantConfig');

const getSettings = (req, res) => {
  try {
    const rows = db.prepare('SELECT key, value FROM restaurant_settings').all();
    const settings = {};
    for (const r of rows) {
      settings[r.key] = r.value;
    }
    const billingConfig = getBillingConfig(db);
    res.json({
      success: true,
      data: {
        ...settings,
        taxesEnabled: billingConfig.taxesEnabled,
        charges: billingConfig.charges,
        gstin: billingConfig.gstin,
        pureVeg: billingConfig.pureVeg,
        dietaryMode: billingConfig.dietaryMode,
        menuShowPhotos: billingConfig.menuShowPhotos,
        menuTheme: billingConfig.menuTheme,
        customThemes: billingConfig.customThemes,
        hiddenPresets: billingConfig.hiddenPresets,
        presetOverrides: billingConfig.presetOverrides,
        storeClosingTime: billingConfig.storeClosingTime,
        storeClosed: billingConfig.storeClosed,
        businessCycleStartedAt: billingConfig.businessCycleStartedAt,
        platformCommissions: billingConfig.platformCommissions,
        nonVegDishCount: getNonVegDishCount(db),
        features: billingConfig.features,
        limits: billingConfig.limits,
        usage: getUsageCounts(db),
        costPriceStatus: getCostPriceStatus(db)
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

const getPublicBillingConfig = (req, res) => {
  try {
    const billingConfig = getBillingConfig(db);
    res.json({ success: true, data: billingConfig });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

const updateSettings = (req, res) => {
  const updates = req.body || {};
  const allowedKeys = [
    'restaurant_name',
    'google_review_url',
    'owner_whatsapp',
    'owner_email',
    'whatsapp_country_code',
    'gstin'
  ];

  try {
    const isSuperAdmin = req.user?.role === 'superadmin';
    const { features } = getLicenseConfig(db);

    const touchesTaxSettings =
      updates.taxesEnabled !== undefined ||
      updates.billing_taxes_enabled !== undefined ||
      updates.charges !== undefined ||
      updates.billing_charges_config !== undefined ||
      updates.gstin !== undefined;

    if (!isSuperAdmin && touchesTaxSettings && features.taxConfig === false) {
      return res.status(403).json({
        success: false,
        code: 'FEATURE_DISABLED',
        message: 'Tax & Service Charge settings are locked by Super Admin.'
      });
    }

    const touchesPureVeg =
      updates.pureVeg !== undefined ||
      updates.pure_veg !== undefined ||
      updates.dietaryMode !== undefined ||
      updates.dietary_mode !== undefined;
    if (!isSuperAdmin && touchesPureVeg && features.pureVegToggle === false) {
      return res.status(403).json({
        success: false,
        code: 'FEATURE_DISABLED',
        message: 'Food / dietary mode toggle is locked by Super Admin.'
      });
    }

    let nextTaxesEnabled;
    if (updates.taxesEnabled !== undefined) {
      nextTaxesEnabled = updates.taxesEnabled ? 'true' : 'false';
    } else if (updates.billing_taxes_enabled !== undefined) {
      nextTaxesEnabled = String(updates.billing_taxes_enabled).toLowerCase() !== 'false' ? 'true' : 'false';
    }

    let nextPureVeg;
    let nextDietaryMode;
    if (updates.dietaryMode !== undefined || updates.dietary_mode !== undefined) {
      const rawDm = String(updates.dietaryMode !== undefined ? updates.dietaryMode : updates.dietary_mode).trim().toLowerCase();
      if (!VALID_DIETARY_MODES.has(rawDm)) {
        return res.status(400).json({ success: false, message: 'Invalid dietaryMode. Use pure_veg, veg_jain, or all.' });
      }
      nextDietaryMode = rawDm;
      nextPureVeg = (rawDm === 'pure_veg' || rawDm === 'veg_jain') ? 'true' : 'false';
    } else if (updates.pureVeg !== undefined) {
      const pvBool = updates.pureVeg === true || String(updates.pureVeg).toLowerCase() === 'true';
      nextPureVeg = pvBool ? 'true' : 'false';
      nextDietaryMode = pvBool ? 'pure_veg' : 'all';
    } else if (updates.pure_veg !== undefined) {
      const pvBool = updates.pure_veg === true || String(updates.pure_veg).toLowerCase() === 'true';
      nextPureVeg = pvBool ? 'true' : 'false';
      nextDietaryMode = pvBool ? 'pure_veg' : 'all';
    }

    let nextMenuShowPhotos;
    if (updates.menuShowPhotos !== undefined || updates.menu_show_photos !== undefined) {
      const rawPhotos = updates.menuShowPhotos !== undefined ? updates.menuShowPhotos : updates.menu_show_photos;
      nextMenuShowPhotos = (rawPhotos === true || String(rawPhotos).toLowerCase() === 'true') ? 'true' : 'false';
    }

    const currentBilling = getBillingConfig(db);
    let effectiveCustomThemes = currentBilling.customThemes || [];
    let nextCustomThemesJson;
    if (updates.customThemes !== undefined || updates.menu_custom_themes !== undefined) {
      const rawCT = updates.customThemes !== undefined ? updates.customThemes : updates.menu_custom_themes;
      const parsedCT = typeof rawCT === 'string' ? JSON.parse(rawCT) : rawCT;
      effectiveCustomThemes = validateAndNormalizeCustomThemes(parsedCT);
      nextCustomThemesJson = JSON.stringify(effectiveCustomThemes);
    }

    let effectiveHiddenPresets = currentBilling.hiddenPresets || [];
    let nextHiddenPresetsJson;
    if (updates.hiddenPresets !== undefined || updates.menu_hidden_presets !== undefined) {
      const rawHP = updates.hiddenPresets !== undefined ? updates.hiddenPresets : updates.menu_hidden_presets;
      const parsedHP = typeof rawHP === 'string' ? JSON.parse(rawHP) : rawHP;
      effectiveHiddenPresets = validateAndNormalizeHiddenPresets(parsedHP);
      nextHiddenPresetsJson = JSON.stringify(effectiveHiddenPresets);
    }

    let nextPresetOverridesJson;
    if (updates.presetOverrides !== undefined || updates.menu_preset_overrides !== undefined) {
      const rawPO = updates.presetOverrides !== undefined ? updates.presetOverrides : updates.menu_preset_overrides;
      const parsedPO = typeof rawPO === 'string' ? JSON.parse(rawPO) : rawPO;
      const normalizedPO = validateAndNormalizePresetOverrides(parsedPO);
      nextPresetOverridesJson = JSON.stringify(normalizedPO);
    }

    let nextStoreClosingTime;
    if (updates.storeClosingTime !== undefined || updates.store_closing_time !== undefined) {
      const rawTime = updates.storeClosingTime !== undefined ? updates.storeClosingTime : updates.store_closing_time;
      nextStoreClosingTime = normalizeTimeHHMM(rawTime, '04:00');
    }

    let nextStoreClosed;
    if (updates.storeClosed !== undefined || updates.store_is_closed !== undefined) {
      const rawClosed = updates.storeClosed !== undefined ? updates.storeClosed : updates.store_is_closed;
      nextStoreClosed = (rawClosed === true || String(rawClosed).toLowerCase() === 'true') ? 'true' : 'false';
    }

    const shouldCloseCycle = Boolean(updates.closeBusinessCycle || updates.startNewBusinessCycle);

    let nextMenuTheme;
    const hiddenPresetSet = new Set(effectiveHiddenPresets);
    if (updates.menuTheme !== undefined || updates.menu_theme !== undefined) {
      const rawTheme = String(updates.menuTheme !== undefined ? updates.menuTheme : updates.menu_theme).trim();
      const allowedCustomIds = new Set(effectiveCustomThemes.map(t => t.id));
      if ((VALID_MENU_THEMES.has(rawTheme) && !hiddenPresetSet.has(rawTheme)) || allowedCustomIds.has(rawTheme)) {
        nextMenuTheme = rawTheme;
      } else {
        nextMenuTheme = 'midnight_gold';
      }
    } else if (nextCustomThemesJson !== undefined || nextHiddenPresetsJson !== undefined) {
      const allowedCustomIds = new Set(effectiveCustomThemes.map(t => t.id));
      const activeIsPreset = VALID_MENU_THEMES.has(currentBilling.menuTheme) && !hiddenPresetSet.has(currentBilling.menuTheme);
      if (!activeIsPreset && !allowedCustomIds.has(currentBilling.menuTheme)) {
        nextMenuTheme = 'midnight_gold';
      }
    }

    let nextPlatformCommissionsJson;
    if (updates.platformCommissions !== undefined || updates.platform_commissions !== undefined) {
      const rawComm = updates.platformCommissions !== undefined ? updates.platformCommissions : updates.platform_commissions;
      const parsedComm = typeof rawComm === 'string' ? JSON.parse(rawComm) : rawComm;
      if (parsedComm && typeof parsedComm === 'object' && !Array.isArray(parsedComm)) {
        const normalized = {};
        for (const [k, v] of Object.entries(parsedComm)) {
          const num = Number(v);
          if (k.trim() && Number.isFinite(num) && num >= 0 && num <= 100) {
            normalized[k.trim()] = parseFloat(num.toFixed(2));
          }
        }
        nextPlatformCommissionsJson = JSON.stringify(normalized);
      }
    }

    let nextChargesJson;
    if (updates.charges !== undefined || updates.billing_charges_config !== undefined) {
      const raw = updates.charges !== undefined ? updates.charges : updates.billing_charges_config;
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const validated = validateAndNormalizeCharges(parsed);
      nextChargesJson = JSON.stringify(validated);
    }

    const upsert = db.prepare(`
      INSERT INTO restaurant_settings (key, value, updated_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
    `);

    db.transaction(() => {
      for (const k of allowedKeys) {
        if (updates[k] !== undefined) {
          upsert.run(k, String(updates[k]).trim());
        }
      }
      if (nextTaxesEnabled !== undefined) {
        upsert.run('billing_taxes_enabled', nextTaxesEnabled);
      }
      if (nextPureVeg !== undefined) {
        upsert.run('pure_veg', nextPureVeg);
      }
      if (nextDietaryMode !== undefined) {
        upsert.run('dietary_mode', nextDietaryMode);
      }
      if (nextMenuShowPhotos !== undefined) {
        upsert.run('menu_show_photos', nextMenuShowPhotos);
      }
      if (nextCustomThemesJson !== undefined) {
        upsert.run('menu_custom_themes', nextCustomThemesJson);
      }
      if (nextHiddenPresetsJson !== undefined) {
        upsert.run('menu_hidden_presets', nextHiddenPresetsJson);
      }
      if (nextPresetOverridesJson !== undefined) {
        upsert.run('menu_preset_overrides', nextPresetOverridesJson);
      }
      if (nextMenuTheme !== undefined) {
        upsert.run('menu_theme', nextMenuTheme);
      }
      if (nextStoreClosingTime !== undefined) {
        upsert.run('store_closing_time', nextStoreClosingTime);
      }
      if (nextStoreClosed !== undefined) {
        upsert.run('store_is_closed', nextStoreClosed);
      }
      if (shouldCloseCycle) {
        const nowUtc = new Date().toISOString().replace('T', ' ').substring(0, 19);
        upsert.run('business_cycle_started_at', nowUtc);
      }
      if (nextPlatformCommissionsJson !== undefined) {
        upsert.run('platform_commissions', nextPlatformCommissionsJson);
      }
      if (nextChargesJson !== undefined) {
        upsert.run('billing_charges_config', nextChargesJson);
      }
    })();

    const rows = db.prepare('SELECT key, value FROM restaurant_settings').all();
    const settings = {};
    for (const r of rows) settings[r.key] = r.value;
    const billingConfig = getBillingConfig(db);
    const nonVegDishCount = getNonVegDishCount(db);

    if (req.io) {
      req.io.of('/admin').emit('settings:billingUpdated', billingConfig);
      req.io.of('/waiter').emit('settings:billingUpdated', billingConfig);
      req.io.of('/customer').emit('settings:billingUpdated', billingConfig);

      if (nextPureVeg !== undefined || nextDietaryMode !== undefined || nextMenuShowPhotos !== undefined || nextMenuTheme !== undefined || nextCustomThemesJson !== undefined || nextHiddenPresetsJson !== undefined || nextPresetOverridesJson !== undefined || nextStoreClosingTime !== undefined || nextStoreClosed !== undefined || shouldCloseCycle) {
        const restPayload = {
          pureVeg: billingConfig.pureVeg,
          dietaryMode: billingConfig.dietaryMode,
          nonVegDishCount,
          menuShowPhotos: billingConfig.menuShowPhotos,
          menuTheme: billingConfig.menuTheme,
          customThemes: billingConfig.customThemes,
          hiddenPresets: billingConfig.hiddenPresets,
          presetOverrides: billingConfig.presetOverrides,
          storeClosingTime: billingConfig.storeClosingTime,
          storeClosed: billingConfig.storeClosed,
          businessCycleStartedAt: billingConfig.businessCycleStartedAt
        };
        req.io.of('/admin').emit('settings:restaurantUpdated', restPayload);
        req.io.of('/waiter').emit('settings:restaurantUpdated', restPayload);
        req.io.of('/customer').emit('settings:restaurantUpdated', restPayload);
        req.io.of('/kitchen').emit('settings:restaurantUpdated', restPayload);
        if (nextPureVeg !== undefined) {
          req.io.of('/admin').emit('menu:costStatusUpdated', getCostPriceStatus(db));
        }
      }
    }

    res.json({
      success: true,
      data: {
        ...settings,
        taxesEnabled: billingConfig.taxesEnabled,
        charges: billingConfig.charges,
        gstin: billingConfig.gstin,
        pureVeg: billingConfig.pureVeg,
        dietaryMode: billingConfig.dietaryMode,
        menuShowPhotos: billingConfig.menuShowPhotos,
        menuTheme: billingConfig.menuTheme,
        customThemes: billingConfig.customThemes,
        hiddenPresets: billingConfig.hiddenPresets,
        presetOverrides: billingConfig.presetOverrides,
        storeClosingTime: billingConfig.storeClosingTime,
        storeClosed: billingConfig.storeClosed,
        businessCycleStartedAt: billingConfig.businessCycleStartedAt,
        platformCommissions: billingConfig.platformCommissions,
        nonVegDishCount,
        features: billingConfig.features,
        limits: billingConfig.limits,
        usage: getUsageCounts(db),
        costPriceStatus: getCostPriceStatus(db)
      },
      message: 'Settings saved successfully.'
    });
  } catch (err) {
    res.status(err.message && !err.message.includes('SQLITE') ? 400 : 500).json({ success: false, message: err.message });
  }
};

// Public Digital Receipt lookup by sessionId (for WhatsApp Digital Receipt & Review Funnel)
const getPublicReceipt = (req, res) => {
  const { sessionId } = req.params;
  if (!sessionId) {
    return res.status(400).json({ success: false, message: 'Session ID is required.' });
  }

  try {
    const orders = db.prepare(`
      SELECT o.*,
        CASE
          WHEN o.order_type = 'takeaway' THEN 'Takeaway'
          WHEN o.order_type = 'delivery' THEN 'Free Home Delivery'
          WHEN t.is_deleted = 1 THEN COALESCE(t.table_number, 'Table ' || o.table_id) || ' (Deleted)'
          ELSE COALESCE(t.table_number, 'Table ' || o.table_id)
        END as table_number
      FROM orders o
      LEFT JOIN tables t ON o.table_id = t.id
      WHERE o.session_id = ? AND o.is_hidden = 0
      ORDER BY o.placed_at ASC
    `).all(sessionId);

    if (orders.length === 0) {
      return res.status(404).json({ success: false, message: 'Receipt not found.' });
    }

    for (const ord of orders) {
      ord.items = db.prepare(`
        SELECT oi.*, m.name, m.is_veg
        FROM order_items oi
        JOIN menu_items m ON oi.menu_item_id = m.id
        WHERE oi.order_id = ? AND COALESCE(oi.is_cancelled, 0) = 0
      `).all(ord.id);
    }

    const settingsRows = db.prepare('SELECT key, value FROM restaurant_settings').all();
    const settings = {};
    for (const r of settingsRows) settings[r.key] = r.value;

    const existingFeedback = db.prepare(
      'SELECT rating, comment, routed_to, created_at FROM receipt_feedback WHERE session_id = ? ORDER BY id DESC LIMIT 1'
    ).get(sessionId);

    const subtotal = orders.reduce((s, o) => s + (o.subtotal_amount > 0 ? o.subtotal_amount : o.total_amount + (o.discount_amount || 0)), 0);
    const totalDiscount = orders.reduce((s, o) => s + (o.discount_amount || 0), 0);
    const taxAmount = parseFloat(orders.reduce((s, o) => s + (o.tax_amount || 0), 0).toFixed(2));
    const grandTotal = parseFloat(orders.reduce((s, o) => s + o.total_amount, 0).toFixed(2));

    const mergedBreakdown = [];
    for (const ord of orders) {
      if (ord.tax_breakdown) {
        try {
          const parsed = JSON.parse(ord.tax_breakdown);
          if (Array.isArray(parsed)) {
            for (const item of parsed) {
              mergedBreakdown.push(item);
            }
          }
        } catch {}
      }
    }

    res.json({
      success: true,
      data: {
        sessionId,
        tableId: orders[0].table_id,
        tableNumber: orders[0].table_number,
        orderType: orders[0].order_type || 'dine_in',
        paymentMethod: orders[0].payment_method || 'Cash',
        customerName: orders[0].customer_name || '',
        customerPhone: orders[0].customer_phone || '',
        placedAt: orders[0].placed_at,
        orders,
        subtotal,
        totalDiscount,
        taxAmount,
        taxBreakdown: mergedBreakdown,
        grandTotal,
        restaurantName: settings.restaurant_name || 'Yummy Bites',
        gstin: settings.gstin !== undefined ? settings.gstin : '27AAAAA1111A1Z1',
        googleReviewUrl: settings.google_review_url || '',
        existingFeedback: existingFeedback || null
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Public Feedback Funnel: 4-5 stars -> Google Maps Review redirect; 1-3 stars -> Private Customer Report
const submitReceiptFeedback = (req, res) => {
  const { sessionId } = req.params;
  const { rating, comment = '', customerPhone = '' } = req.body;
  const parsedRating = parseInt(rating);

  if (!parsedRating || parsedRating < 1 || parsedRating > 5) {
    return res.status(400).json({ success: false, message: 'Rating must be between 1 and 5.' });
  }

  try {
    const order = db.prepare('SELECT id, table_id, customer_name, customer_phone FROM orders WHERE session_id = ? LIMIT 1').get(sessionId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Receipt session not found.' });
    }

    const settingsRows = db.prepare('SELECT key, value FROM restaurant_settings').all();
    const settings = {};
    for (const r of settingsRows) settings[r.key] = r.value;

    const isPositive = parsedRating >= 4;
    const routedTo = isPositive ? 'google_review' : 'private_report';
    let reportId = null;

    db.transaction(() => {
      if (!isPositive) {
        const cleanComment = comment && comment.trim().length >= 3
          ? comment.trim()
          : 'Customer shared low satisfaction rating via digital receipt.';
        const description = `[${parsedRating}★ Receipt Feedback | Session ${sessionId}${customerPhone ? ` | Tel: ${customerPhone}` : ''}] ${cleanComment}`;

        const repInfo = db.prepare(`
          INSERT INTO customer_reports (table_id, type, items, description, status, created_at)
          VALUES (?, 'other', '[]', ?, 'unread', datetime('now'))
        `).run(order.table_id, description);
        reportId = repInfo.lastInsertRowid;
      }

      db.prepare(`
        INSERT INTO receipt_feedback (session_id, table_id, rating, comment, customer_phone, routed_to, report_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(sessionId, order.table_id, parsedRating, comment.trim(), customerPhone.trim() || order.customer_phone || '', routedTo, reportId);
    })();

    if (!isPositive && reportId && req.io) {
      const report = db.prepare(`
        SELECT r.*,
          CASE
            WHEN t.is_deleted = 1 THEN COALESCE(t.table_number, 'Table ' || r.table_id) || ' (Deleted)'
            ELSE COALESCE(t.table_number, 'Table ' || r.table_id)
          END as table_number
        FROM customer_reports r
        LEFT JOIN tables t ON r.table_id = t.id
        WHERE r.id = ?
      `).get(reportId);
      if (report) {
        req.io.of('/admin').to('admin:global').emit('report:new', report);
      }
    }

    res.json({
      success: true,
      data: {
        rating: parsedRating,
        routedTo,
        googleReviewUrl: isPositive ? (settings.google_review_url || '') : null,
        reportId
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * Reset store operational data cleanly:
 * - clearMenu: clears all menu items, sizes/add-ons, and categories
 * - clearHistoryAndBilling / startNewSession: clears all orders, KOTs, billing history,
 *   cancellations, feedback, reports, cash shifts, and frees/unmerges all tables back to #1
 */
const resetStoreData = (req, res) => {
  const body = req.body || {};
  const clearMenu = Boolean(body.clearMenu);
  const clearHistory = Boolean(body.clearHistoryAndBilling || body.startNewSession);

  if (!clearMenu && !clearHistory) {
    return res.status(400).json({
      success: false,
      message: 'Select at least one reset option (Clear Whole Menu or Start New Session).'
    });
  }

  try {
    const summary = {
      clearedMenu: clearMenu,
      clearedHistoryAndBilling: clearHistory,
      deletedOrders: 0,
      deletedMenuItems: 0,
      hiddenMenuItems: 0
    };

    db.transaction(() => {
      if (clearHistory) {
        summary.deletedOrders = db.prepare('SELECT COUNT(*) as c FROM orders').get()?.c || 0;
        db.prepare('DELETE FROM kot_items').run();
        db.prepare('DELETE FROM kot').run();
        db.prepare('DELETE FROM order_item_cancellations').run();
        db.prepare('DELETE FROM order_items').run();
        db.prepare('DELETE FROM receipt_feedback').run();
        db.prepare('DELETE FROM customer_reports').run();
        db.prepare('DELETE FROM orders').run();
        db.prepare('DELETE FROM cash_payouts').run();
        db.prepare('DELETE FROM cash_shifts').run();
        db.prepare('UPDATE tables SET status = ?, is_occupied = 0, merged_with_id = NULL, group_id = NULL').run('free');
        db.prepare('DELETE FROM table_groups').run();
        db.prepare(`
          DELETE FROM sqlite_sequence
          WHERE name IN ('orders', 'order_items', 'kot', 'kot_items', 'order_item_cancellations', 'cash_shifts', 'cash_payouts', 'customer_reports', 'receipt_feedback', 'table_groups')
        `).run();
      }

      if (clearMenu) {
        db.prepare('DELETE FROM menu_item_variants').run();
        const delInfo = db.prepare('DELETE FROM menu_items WHERE id NOT IN (SELECT DISTINCT menu_item_id FROM order_items)').run();
        summary.deletedMenuItems = delInfo.changes || 0;
        const hideInfo = db.prepare("UPDATE menu_items SET is_hidden = 1, is_available = 0, updated_at = datetime('now')").run();
        summary.hiddenMenuItems = hideInfo.changes || 0;
        db.prepare('DELETE FROM categories').run();

        const remainingMenu = db.prepare('SELECT COUNT(*) as c FROM menu_items').get()?.c || 0;
        if (remainingMenu === 0) {
          db.prepare("DELETE FROM sqlite_sequence WHERE name IN ('menu_items', 'menu_item_variants', 'categories')").run();
        } else {
          db.prepare("DELETE FROM sqlite_sequence WHERE name IN ('menu_item_variants', 'categories')").run();
        }
      }
    })();

    const costStatus = getCostPriceStatus(db);
    if (req.io) {
      if (clearMenu) {
        req.io.of('/customer').emit('menu:updated', { reset: true });
        req.io.of('/admin').emit('menu:updated', { reset: true });
      }
      if (clearHistory) {
        req.io.of('/admin').emit('table:statusChanged', { reset: true });
        req.io.of('/waiter').emit('table:statusChanged', { reset: true });
        req.io.of('/customer').emit('table:orderUpdated', { reset: true });
        req.io.of('/kitchen').emit('kot:new', { reset: true });
        req.io.of('/admin').emit('order:billed', { reset: true });
      }
      req.io.of('/admin').emit('menu:costStatusUpdated', costStatus);
    }

    res.json({
      success: true,
      data: summary,
      costPriceStatus: costStatus,
      message: clearMenu && clearHistory
        ? 'Fresh start complete: Whole menu, orders, KOT history, billing, and shifts cleared.'
        : clearMenu
          ? 'Whole menu and categories cleared.'
          : 'New session started: Orders, KOT history, billing history, and shifts cleared.'
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to reset store data.' });
  }
};

module.exports = {
  getSettings,
  getPublicBillingConfig,
  updateSettings,
  resetStoreData,
  getPublicReceipt,
  submitReceiptFeedback
};
