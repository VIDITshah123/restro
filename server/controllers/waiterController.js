const db = require('../db');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { JWT_SECRET, verifyGoogleIdToken } = require('../config/security');

const isPinUnique = async (cleanPin, excludeWaiterId = null) => {
  const admins = db.prepare("SELECT id, pin_hash FROM admins WHERE pin_hash IS NOT NULL AND pin_hash != ''").all();
  for (const a of admins) {
    if (await bcrypt.compare(cleanPin, a.pin_hash)) return false;
  }
  const waiters = excludeWaiterId
    ? db.prepare("SELECT id, pin_hash FROM waiters WHERE pin_hash IS NOT NULL AND pin_hash != '' AND id != ?").all(excludeWaiterId)
    : db.prepare("SELECT id, pin_hash FROM waiters WHERE pin_hash IS NOT NULL AND pin_hash != ''").all();
  for (const w of waiters) {
    if (await bcrypt.compare(cleanPin, w.pin_hash)) return false;
  }
  return true;
};

// ── Admin: List all waiters ──────────────────────────────────────────────────
const getWaiters = (req, res) => {
  const waiters = db.prepare(`
    SELECT id, name, userid, email, is_active,
           CASE WHEN pin_hash IS NOT NULL AND pin_hash != '' THEN 1 ELSE 0 END as has_pin,
           COALESCE(can_place_order, 1) as can_place_order,
           COALESCE(can_cancel_order, 0) as can_cancel_order,
           COALESCE(can_place_online_order, 0) as can_place_online_order,
           COALESCE(can_place_takeaway_delivery, 0) as can_place_takeaway_delivery,
           created_at 
    FROM waiters 
    ORDER BY created_at DESC
  `).all();
  res.json({ success: true, data: waiters });
};

// ── Admin: Create waiter ─────────────────────────────────────────────────────
const createWaiter = async (req, res) => {
  const {
    name,
    email,
    userid,
    password,
    pin,
    can_place_order = 1,
    can_cancel_order = 0,
    can_place_online_order = 0,
    can_place_takeaway_delivery = 0
  } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, message: 'Waiter name is required' });
  }

  let pinHash = '';
  if (pin !== undefined && String(pin).trim() !== '') {
    const cleanPin = String(pin).trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      return res.status(400).json({ success: false, message: 'Quick-switch PIN must be exactly 4 digits.' });
    }
    if (!(await isPinUnique(cleanPin))) {
      return res.status(409).json({ success: false, message: 'This 4-digit PIN is already assigned to another staff member.' });
    }
    pinHash = await bcrypt.hash(cleanPin, 10);
  }

  // Admin provides email id for Google Auth
  const effectiveEmail = email ? email.trim().toLowerCase() : null;
  const effectiveUserId = (userid && userid.trim()) ? userid.trim() : (effectiveEmail ? effectiveEmail.split('@')[0] : `waiter_${Date.now()}`);
  const passToHash = password || Math.random().toString(36).slice(-8);

  try {
    const hash = await bcrypt.hash(passToHash, 10);
    const info = db.prepare(`
      INSERT INTO waiters (
        name, userid, email, password_hash, pin_hash, is_active,
        can_place_order, can_cancel_order, can_place_online_order, can_place_takeaway_delivery
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
    `).run(
      name.trim(),
      effectiveUserId,
      effectiveEmail,
      hash,
      pinHash,
      can_place_order ? 1 : 0,
      can_cancel_order ? 1 : 0,
      can_place_online_order ? 1 : 0,
      can_place_takeaway_delivery ? 1 : 0
    );

    const created = db.prepare('SELECT id, name, userid, email, is_active, can_place_order, can_cancel_order, can_place_online_order, can_place_takeaway_delivery, created_at FROM waiters WHERE id = ?').get(info.lastInsertRowid);
    res.json({ success: true, data: created });
  } catch (e) {
    if (e.message.includes('UNIQUE')) {
      return res.status(409).json({ success: false, message: 'User ID or Email already registered for another waiter' });
    }
    res.status(500).json({ success: false, message: e.message });
  }
};

// ── Admin: Update waiter ─────────────────────────────────────────────────────
const updateWaiter = async (req, res) => {
  const { id } = req.params;
  const {
    name,
    email,
    userid,
    password,
    pin,
    is_active,
    can_place_order,
    can_cancel_order,
    can_place_online_order,
    can_place_takeaway_delivery
  } = req.body;

  const waiter = db.prepare('SELECT * FROM waiters WHERE id = ?').get(id);
  if (!waiter) return res.status(404).json({ success: false, message: 'Waiter not found' });

  let newPinHash = waiter.pin_hash || '';
  if (pin !== undefined && String(pin).trim() !== '') {
    const cleanPin = String(pin).trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      return res.status(400).json({ success: false, message: 'Quick-switch PIN must be exactly 4 digits.' });
    }
    if (!(await isPinUnique(cleanPin, waiter.id))) {
      return res.status(409).json({ success: false, message: 'This 4-digit PIN is already assigned to another staff member.' });
    }
    newPinHash = await bcrypt.hash(cleanPin, 10);
  }

  const newName = name !== undefined ? name.trim() : waiter.name;
  const newEmail = email !== undefined ? (email ? email.trim().toLowerCase() : null) : waiter.email;
  const newUserid = userid !== undefined ? userid.trim() : waiter.userid;
  const newActive = is_active !== undefined ? (is_active ? 1 : 0) : waiter.is_active;
  const newCanPlaceOrder = can_place_order !== undefined ? (can_place_order ? 1 : 0) : waiter.can_place_order;
  const newCanCancelOrder = can_cancel_order !== undefined ? (can_cancel_order ? 1 : 0) : waiter.can_cancel_order;
  const newCanPlaceOnline = can_place_online_order !== undefined ? (can_place_online_order ? 1 : 0) : waiter.can_place_online_order;
  const newCanPlaceTakeaway = can_place_takeaway_delivery !== undefined ? (can_place_takeaway_delivery ? 1 : 0) : waiter.can_place_takeaway_delivery;
  const newHash = password ? await bcrypt.hash(password, 10) : waiter.password_hash;

  try {
    db.prepare(`
      UPDATE waiters 
      SET name=?, userid=?, email=?, password_hash=?, pin_hash=?, is_active=?,
          can_place_order=?, can_cancel_order=?, can_place_online_order=?, can_place_takeaway_delivery=?
      WHERE id=?
    `).run(
      newName, newUserid, newEmail, newHash, newPinHash, newActive,
      newCanPlaceOrder, newCanCancelOrder, newCanPlaceOnline, newCanPlaceTakeaway,
      id
    );

    res.json({ success: true, message: 'Waiter updated successfully.' });
  } catch (e) {
    if (e.message.includes('UNIQUE')) {
      return res.status(409).json({ success: false, message: 'User ID or Email already exists for another account.' });
    }
    res.status(500).json({ success: false, message: e.message });
  }
};

// ── Admin: Delete waiter ─────────────────────────────────────────────────────
const deleteWaiter = (req, res) => {
  const { id } = req.params;
  try {
    db.prepare('DELETE FROM waiters WHERE id=?').run(id);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};

// ── Waiter: Google OAuth Login (Strictly verified ID token server-side) ──────
const googleWaiterLogin = async (req, res) => {
  const { credential } = req.body;
  try {
    const { email: targetEmail } = await verifyGoogleIdToken(credential);

    const waiter = db.prepare('SELECT * FROM waiters WHERE LOWER(email) = LOWER(?)').get(targetEmail);

    if (!waiter) {
      return res.status(403).json({
        success: false,
        message: `Access denied. Email "${targetEmail}" is not registered by the Admin for Waiter access.`
      });
    }

    if (!waiter.is_active) {
      return res.status(403).json({
        success: false,
        message: 'Your waiter account has been deactivated by the Admin.'
      });
    }

    const permissions = {
      can_place_order: Boolean(waiter.can_place_order !== 0),
      can_cancel_order: Boolean(waiter.can_cancel_order),
      can_place_online_order: Boolean(waiter.can_place_online_order),
      can_place_takeaway_delivery: Boolean(waiter.can_place_takeaway_delivery)
    };

    const token = jwt.sign(
      { id: waiter.id, role: 'waiter', name: waiter.name, email: waiter.email, permissions },
      JWT_SECRET,
      { expiresIn: '12h' }
    );

    res.json({
      success: true,
      data: {
        token,
        role: 'waiter',
        name: waiter.name,
        email: waiter.email,
        waiterId: waiter.id,
        permissions
      }
    });
  } catch (err) {
    return res.status(err.statusCode || 401).json({
      success: false,
      message: err.message || 'Google authentication failed.'
    });
  }
};

// ── Waiter: Legacy ID/Password Login ─────────────────────────────────────────
const waiterLogin = async (req, res) => {
  const { userid, password } = req.body;
  const cleanUser = String(userid || '').trim();
  if (!cleanUser || !password) {
    return res.status(400).json({ success: false, message: 'User ID/Email and password are required.' });
  }
  const waiter = db.prepare('SELECT * FROM waiters WHERE (LOWER(userid) = LOWER(?) OR LOWER(email) = LOWER(?)) AND is_active = 1').get(cleanUser, cleanUser);
  if (!waiter) return res.status(401).json({ success: false, message: 'Invalid User ID/Email or inactive account.' });

  const isMatch = await bcrypt.compare(password, waiter.password_hash);
  if (!isMatch) return res.status(401).json({ success: false, message: 'Invalid password.' });

  const permissions = {
    can_place_order: Boolean(waiter.can_place_order !== 0),
    can_cancel_order: Boolean(waiter.can_cancel_order),
    can_place_online_order: Boolean(waiter.can_place_online_order),
    can_place_takeaway_delivery: Boolean(waiter.can_place_takeaway_delivery)
  };

  const token = jwt.sign(
    { id: waiter.id, role: 'waiter', name: waiter.name, email: waiter.email, permissions },
    JWT_SECRET,
    { expiresIn: '12h' }
  );
  res.json({
    success: true,
    data: {
      token,
      role: 'waiter',
      name: waiter.name,
      email: waiter.email,
      waiterId: waiter.id,
      permissions
    }
  });
};

// ── Waiter: Get Live Orders Placed by Waiter (Task 10 KDS Overview) ───────────
const getWaiterLiveOrders = (req, res) => {
  try {
    const waiterId = req.user?.id;
    let query = `
      SELECT o.*,
        CASE
          WHEN o.order_type = 'takeaway' THEN 'Takeaway'
          WHEN o.order_type = 'delivery' THEN 'Free Home Delivery'
          WHEN t.is_deleted = 1 THEN COALESCE(t.table_number, 'Table ' || o.table_id) || ' (Deleted)'
          ELSE COALESCE(t.table_number, 'Table ' || o.table_id)
        END as table_number,
        k.id as kot_id, k.kot_number, k.status as kot_status, k.generated_at
      FROM orders o
      LEFT JOIN tables t ON o.table_id = t.id
      LEFT JOIN kot k ON o.id = k.order_id
      WHERE o.is_hidden = 0
    `;
    const params = [];
    if (waiterId) {
      query += ` AND (o.waiter_id = ? OR k.waiter_id = ?)`;
      params.push(waiterId, waiterId);
    }
    query += ` ORDER BY o.placed_at DESC LIMIT 60`;
    const orders = db.prepare(query).all(...params);

    for (const ord of orders) {
      ord.items = db.prepare(`
        SELECT oi.*, m.name, m.is_veg
        FROM order_items oi
        JOIN menu_items m ON oi.menu_item_id = m.id
        WHERE oi.order_id = ?
      `).all(ord.id);
    }

    res.json({ success: true, data: orders });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getWaiters,
  createWaiter,
  updateWaiter,
  deleteWaiter,
  waiterLogin,
  googleWaiterLogin,
  getWaiterLiveOrders
};
