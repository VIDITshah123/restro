const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');
const db = require('../db');
const { getBillingConfig, validateAndNormalizeCharges } = require('../utils/taxConfig');
const {
  FEATURE_KEY_MAP,
  LIMIT_KEY_MAP,
  getNonVegDishCount,
  parseOptionalLimit,
  getLicenseConfig,
  getUsageCounts
} = require('../utils/restaurantConfig');

const buildStoreSettingsPayload = () => {
  const rows = db.prepare('SELECT key, value FROM restaurant_settings').all();
  const settings = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const billing = getBillingConfig(db);

  return {
    restaurant_name: settings.restaurant_name || billing.restaurantName || 'Yummy Bites',
    google_review_url: settings.google_review_url || '',
    owner_whatsapp: settings.owner_whatsapp || '',
    owner_email: settings.owner_email || '',
    whatsapp_country_code: settings.whatsapp_country_code || '91',
    gstin: billing.gstin,
    taxesEnabled: billing.taxesEnabled,
    charges: billing.charges,
    pureVeg: billing.pureVeg,
    nonVegDishCount: getNonVegDishCount(db)
  };
};

const getSuperAdminOverview = (req, res) => {
  try {
    const license = getLicenseConfig(db);
    const usage = getUsageCounts(db);
    const storeSettings = buildStoreSettingsPayload();

    const storeAccounts = db.prepare(`
      SELECT id, email, name, role,
             CASE WHEN pin_hash IS NOT NULL AND pin_hash != '' THEN 1 ELSE 0 END as has_pin,
             created_at
      FROM admins
      ORDER BY CASE WHEN role = 'superadmin' THEN 0 WHEN role = 'admin' THEN 1 ELSE 2 END, id ASC
    `).all();

    let dbSizeBytes = 0;
    try {
      const dbFile = path.join(__dirname, '..', 'data', 'restaurant.db');
      if (fs.existsSync(dbFile)) dbSizeBytes = fs.statSync(dbFile).size;
    } catch {
      dbSizeBytes = 0;
    }

    const totalOrders = db.prepare('SELECT COUNT(*) as cnt FROM orders WHERE is_hidden = 0').get()?.cnt || 0;
    const activeOrders = db.prepare("SELECT COUNT(*) as cnt FROM orders WHERE is_hidden = 0 AND COALESCE(status, '') NOT IN ('billed', 'cancelled')").get()?.cnt || 0;
    const activeKots = db.prepare("SELECT COUNT(*) as cnt FROM kot k JOIN orders o ON k.order_id = o.id WHERE k.status != 'served' AND o.is_hidden = 0").get()?.cnt || 0;

    res.json({
      success: true,
      data: {
        license,
        usage,
        storeSettings,
        storeAccounts,
        systemHealth: {
          dbSizeBytes,
          totalOrders,
          activeOrders,
          activeTables: usage.tables,
          activeKots
        }
      }
    });
  } catch (err) {
    console.error('getSuperAdminOverview error:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to load Super Admin overview.' });
  }
};

const updateLicenseConfig = (req, res) => {
  try {
    const { features = {}, limits = {} } = req.body || {};
    const upsert = db.prepare(`
      INSERT INTO restaurant_settings (key, value, updated_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
    `);

    db.transaction(() => {
      for (const [prop, dbKey] of Object.entries(FEATURE_KEY_MAP)) {
        if (features[prop] !== undefined) {
          const val = features[prop] === true || String(features[prop]).toLowerCase() === 'true' ? 'true' : 'false';
          upsert.run(dbKey, val);
        }
      }
      for (const [prop, dbKey] of Object.entries(LIMIT_KEY_MAP)) {
        if (limits[prop] !== undefined) {
          const parsed = parseOptionalLimit(limits[prop]);
          upsert.run(dbKey, parsed === null ? '' : String(parsed));
        }
      }
    })();

    const license = getLicenseConfig(db);
    const usage = getUsageCounts(db);
    const billingConfig = getBillingConfig(db);

    if (req.io) {
      const payload = { ...license, usage };
      req.io.of('/admin').emit('settings:licenseUpdated', payload);
      req.io.of('/waiter').emit('settings:licenseUpdated', payload);
      req.io.of('/customer').emit('settings:licenseUpdated', payload);
      req.io.of('/kitchen').emit('settings:licenseUpdated', payload);

      req.io.of('/admin').emit('settings:billingUpdated', billingConfig);
      req.io.of('/waiter').emit('settings:billingUpdated', billingConfig);
      req.io.of('/customer').emit('settings:billingUpdated', billingConfig);
    }

    res.json({
      success: true,
      data: { license, usage },
      message: 'Plan quotas & features updated successfully.'
    });
  } catch (err) {
    console.error('updateLicenseConfig error:', err);
    res.status(400).json({ success: false, message: err.message || 'Failed to update license config.' });
  }
};

const updateStoreSettingsBySuperAdmin = (req, res) => {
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
    let nextTaxesEnabled;
    if (updates.taxesEnabled !== undefined) {
      nextTaxesEnabled = updates.taxesEnabled ? 'true' : 'false';
    }
    let nextPureVeg;
    if (updates.pureVeg !== undefined) {
      nextPureVeg = updates.pureVeg === true || String(updates.pureVeg).toLowerCase() === 'true' ? 'true' : 'false';
    }
    let nextChargesJson;
    if (updates.charges !== undefined) {
      const parsed = typeof updates.charges === 'string' ? JSON.parse(updates.charges) : updates.charges;
      nextChargesJson = JSON.stringify(validateAndNormalizeCharges(parsed));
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
      if (nextTaxesEnabled !== undefined) upsert.run('billing_taxes_enabled', nextTaxesEnabled);
      if (nextPureVeg !== undefined) upsert.run('pure_veg', nextPureVeg);
      if (nextChargesJson !== undefined) upsert.run('billing_charges_config', nextChargesJson);
    })();

    const billingConfig = getBillingConfig(db);
    const nonVegDishCount = getNonVegDishCount(db);
    const storeSettings = buildStoreSettingsPayload();

    if (req.io) {
      req.io.of('/admin').emit('settings:billingUpdated', billingConfig);
      req.io.of('/waiter').emit('settings:billingUpdated', billingConfig);
      req.io.of('/customer').emit('settings:billingUpdated', billingConfig);

      if (nextPureVeg !== undefined) {
        const dietPayload = { pureVeg: billingConfig.pureVeg, nonVegDishCount };
        req.io.of('/admin').emit('settings:restaurantUpdated', dietPayload);
        req.io.of('/waiter').emit('settings:restaurantUpdated', dietPayload);
        req.io.of('/customer').emit('settings:restaurantUpdated', dietPayload);
        req.io.of('/kitchen').emit('settings:restaurantUpdated', dietPayload);
      }
    }

    res.json({
      success: true,
      data: storeSettings,
      message: 'Store settings updated cleanly.'
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message || 'Failed to update store settings.' });
  }
};

const createStoreAccount = async (req, res) => {
  try {
    const { email, name = 'Admin', role = 'admin', password, pin } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ success: false, message: 'A valid email is required.' });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
    }
    const cleanRole = role === 'manager' ? 'manager' : 'admin';

    const existing = db.prepare('SELECT id FROM admins WHERE LOWER(email) = LOWER(?)').get(cleanEmail);
    if (existing) {
      return res.status(409).json({ success: false, message: `An account with "${cleanEmail}" already exists.` });
    }

    let pinHash = '';
    if (pin !== undefined && String(pin).trim() !== '') {
      const cleanPin = String(pin).trim();
      if (!/^\d{4}$/.test(cleanPin)) {
        return res.status(400).json({ success: false, message: 'PIN must be exactly 4 digits.' });
      }
      pinHash = await bcrypt.hash(cleanPin, 10);
    }

    const hash = await bcrypt.hash(String(password), 10);
    const info = db.prepare(
      'INSERT INTO admins (email, password_hash, role, name, pin_hash) VALUES (?, ?, ?, ?, ?)'
    ).run(cleanEmail, hash, cleanRole, String(name || 'Admin').trim(), pinHash);

    const created = db.prepare(
      "SELECT id, email, name, role, CASE WHEN pin_hash IS NOT NULL AND pin_hash != '' THEN 1 ELSE 0 END as has_pin, created_at FROM admins WHERE id = ?"
    ).get(info.lastInsertRowid);

    res.status(201).json({ success: true, data: created, message: 'Store login created.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to create account.' });
  }
};

const updateStoreAccount = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM admins WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Account not found.' });
    }

    const { email, name, role, password, pin } = req.body || {};
    const nextEmail = email !== undefined ? String(email).trim().toLowerCase() : existing.email;
    const nextName = name !== undefined ? String(name).trim() : existing.name;

    let nextRole = existing.role;
    if (role !== undefined && existing.role !== 'superadmin') {
      nextRole = role === 'manager' ? 'manager' : 'admin';
    }

    if (nextEmail !== existing.email) {
      const dup = db.prepare('SELECT id FROM admins WHERE LOWER(email) = LOWER(?) AND id != ?').get(nextEmail, id);
      if (dup) {
        return res.status(409).json({ success: false, message: `Email "${nextEmail}" is already in use.` });
      }
    }

    let nextPassHash = existing.password_hash;
    if (password !== undefined && String(password).trim() !== '') {
      if (String(password).length < 6) {
        return res.status(400).json({ success: false, message: 'New password must be at least 6 characters.' });
      }
      nextPassHash = await bcrypt.hash(String(password), 10);
    }

    let nextPinHash = existing.pin_hash || '';
    if (existing.role !== 'superadmin' && pin !== undefined && String(pin).trim() !== '') {
      const cleanPin = String(pin).trim();
      if (!/^\d{4}$/.test(cleanPin)) {
        return res.status(400).json({ success: false, message: 'PIN must be exactly 4 digits.' });
      }
      nextPinHash = await bcrypt.hash(cleanPin, 10);
    }

    db.prepare(
      'UPDATE admins SET email = ?, name = ?, role = ?, password_hash = ?, pin_hash = ? WHERE id = ?'
    ).run(nextEmail, nextName, nextRole, nextPassHash, nextPinHash, id);

    const updated = db.prepare(
      "SELECT id, email, name, role, CASE WHEN pin_hash IS NOT NULL AND pin_hash != '' THEN 1 ELSE 0 END as has_pin, created_at FROM admins WHERE id = ?"
    ).get(id);

    res.json({ success: true, data: updated, message: 'Account updated.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to update account.' });
  }
};

const deleteStoreAccount = (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM admins WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Account not found.' });
    }
    if (existing.role === 'superadmin') {
      return res.status(400).json({ success: false, message: 'Cannot delete Super Admin account.' });
    }
    db.prepare('DELETE FROM admins WHERE id = ?').run(id);
    res.json({ success: true, message: 'Account deleted.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to delete account.' });
  }
};

module.exports = {
  getSuperAdminOverview,
  updateLicenseConfig,
  updateStoreSettingsBySuperAdmin,
  createStoreAccount,
  updateStoreAccount,
  deleteStoreAccount
};
