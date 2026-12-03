const db = require('../db');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { JWT_SECRET, verifyGoogleIdToken } = require('../config/security');
const { getLicenseConfig } = require('../utils/restaurantConfig');

const login = async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ success: false, message: 'Email and password required' });
  }

  const user = db.prepare('SELECT * FROM admins WHERE LOWER(email) = LOWER(?)').get(email.trim());
  if (!user) {
    return res.status(401).json({ success: false, message: 'Invalid credentials' });
  }

  const isMatch = await bcrypt.compare(password, user.password_hash);
  if (!isMatch) {
    return res.status(401).json({ success: false, message: 'Invalid credentials' });
  }

  const token = jwt.sign({ id: user.id, role: user.role, email: user.email, name: user.name || user.email }, JWT_SECRET, { expiresIn: '8h' });

  res.json({ success: true, data: { token, role: user.role, email: user.email, name: user.name || user.email } });
};

const superAdminLogin = async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ success: false, message: 'Email and password required' });
  }

  const user = db.prepare('SELECT * FROM admins WHERE LOWER(email) = LOWER(?)').get(email.trim());
  if (!user) {
    return res.status(401).json({ success: false, message: 'Invalid credentials' });
  }

  const isMatch = await bcrypt.compare(password, user.password_hash);
  if (!isMatch) {
    return res.status(401).json({ success: false, message: 'Invalid credentials' });
  }

  if (user.role !== 'superadmin') {
    return res.status(403).json({ success: false, message: 'Access denied. Super Admin privileges required.' });
  }

  const token = jwt.sign(
    { id: user.id, role: user.role, email: user.email, name: user.name || 'Super Admin' },
    JWT_SECRET,
    { expiresIn: '12h' }
  );

  res.json({ success: true, data: { token, role: user.role, email: user.email, name: user.name || 'Super Admin' } });
};

// Admin Google Auth Login (Strictly verified ID token server-side)
const googleLogin = async (req, res) => {
  const { credential } = req.body;
  try {
    const { email: targetEmail } = await verifyGoogleIdToken(credential);

    const user = db.prepare('SELECT * FROM admins WHERE LOWER(email) = LOWER(?)').get(targetEmail);
    if (!user) {
      return res.status(403).json({
        success: false,
        message: `Access denied. Email "${targetEmail}" is not registered as an Admin.`
      });
    }

    const token = jwt.sign({ id: user.id, role: user.role, email: user.email, name: user.name || user.email }, JWT_SECRET, { expiresIn: '12h' });

    res.json({ success: true, data: { token, role: user.role, email: user.email, name: user.name || user.email } });
  } catch (err) {
    return res.status(err.statusCode || 401).json({
      success: false,
      message: err.message || 'Google authentication failed.'
    });
  }
};

// Role-Based 4-Digit PIN Quick-Switch (Admins, Managers & Active Waiters)
const pinSwitch = async (req, res) => {
  const { pin } = req.body;
  if (!pin || !/^\d{4}$/.test(String(pin).trim())) {
    return res.status(400).json({ success: false, message: 'A valid 4-digit numeric PIN is required.' });
  }
  const cleanPin = String(pin).trim();

  try {
    // Check admins first (never allow PIN quick-switch into superadmin)
    const admins = db.prepare("SELECT * FROM admins WHERE pin_hash IS NOT NULL AND pin_hash != '' AND role != 'superadmin'").all();
    for (const admin of admins) {
      const matched = await bcrypt.compare(cleanPin, admin.pin_hash);
      if (matched) {
        const displayName = admin.name || admin.email;
        const token = jwt.sign(
          { id: admin.id, role: admin.role, email: admin.email, name: displayName },
          JWT_SECRET,
          { expiresIn: '8h' }
        );
        return res.json({
          success: true,
          data: {
            token,
            role: admin.role,
            email: admin.email,
            name: displayName,
            waiterId: null,
            permissions: {
              can_place_order: true,
              can_cancel_order: true,
              can_place_online_order: true,
              can_place_takeaway_delivery: true
            }
          }
        });
      }
    }

    // Check active waiters
    const waiters = db.prepare("SELECT * FROM waiters WHERE is_active = 1 AND pin_hash IS NOT NULL AND pin_hash != ''").all();
    for (const waiter of waiters) {
      const matched = await bcrypt.compare(cleanPin, waiter.pin_hash);
      if (matched) {
        const { features } = getLicenseConfig(db);
        if (features.waiterPortal === false) {
          return res.status(403).json({ success: false, code: 'FEATURE_DISABLED', message: 'Waiter Portal is currently disabled by Super Admin.' });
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
        return res.json({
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
      }
    }

    return res.status(401).json({ success: false, message: 'Invalid 4-digit PIN.' });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// Update logged-in Admin's own 4-digit PIN
const updateMyPin = async (req, res) => {
  const { pin } = req.body;
  if (!pin || !/^\d{4}$/.test(String(pin).trim())) {
    return res.status(400).json({ success: false, message: 'PIN must be exactly 4 digits.' });
  }
  const cleanPin = String(pin).trim();

  try {
    // Ensure PIN isn't already assigned to another admin or waiter
    const admins = db.prepare("SELECT id, email, pin_hash FROM admins WHERE pin_hash IS NOT NULL AND pin_hash != '' AND id != ?").all(req.user.id);
    for (const a of admins) {
      if (await bcrypt.compare(cleanPin, a.pin_hash)) {
        return res.status(409).json({ success: false, message: 'This PIN is already in use by another staff member.' });
      }
    }
    const waiters = db.prepare("SELECT id, pin_hash FROM waiters WHERE pin_hash IS NOT NULL AND pin_hash != ''").all();
    for (const w of waiters) {
      if (await bcrypt.compare(cleanPin, w.pin_hash)) {
        return res.status(409).json({ success: false, message: 'This PIN is already in use by a waiter.' });
      }
    }

    const pinHash = await bcrypt.hash(cleanPin, 10);
    db.prepare('UPDATE admins SET pin_hash = ? WHERE id = ?').run(pinHash, req.user.id);
    res.json({ success: true, message: 'Admin quick-switch PIN updated successfully.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

const logout = (req, res) => {
  res.json({ success: true, message: 'Logged out successfully' });
};

module.exports = { login, superAdminLogin, googleLogin, pinSwitch, updateMyPin, logout };
