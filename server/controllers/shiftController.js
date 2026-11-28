const db = require('../db');

// Helper: calculate live financial summary since shift opened
const computeShiftLiveStats = (shift) => {
  const salesRows = db.prepare(`
    SELECT
      COALESCE(payment_method, 'Cash') as payment_method,
      COALESCE(SUM(total_amount), 0) as total,
      COALESCE(SUM(discount_amount), 0) as discounts
    FROM orders
    WHERE status = 'billed' AND is_hidden = 0 AND updated_at >= ?
    GROUP BY COALESCE(payment_method, 'Cash')
  `).all(shift.opened_at);

  let cashSales = 0;
  let onlineSales = 0;
  let cardSales = 0;
  let totalDiscounts = 0;

  for (const row of salesRows) {
    const pm = String(row.payment_method || 'Cash').toLowerCase();
    totalDiscounts += row.discounts || 0;
    if (pm.includes('online') || pm.includes('upi') || pm.includes('qr')) onlineSales += row.total || 0;
    else if (pm.includes('card')) cardSales += row.total || 0;
    else cashSales += row.total || 0;
  }

  const payouts = db.prepare('SELECT * FROM cash_payouts WHERE shift_id = ? ORDER BY created_at DESC').all(shift.id);
  const totalPayouts = payouts.reduce((s, p) => s + (p.amount || 0), 0);
  const expectedCash = (shift.opening_float || 0) + cashSales - totalPayouts;

  return {
    cashSales: parseFloat(cashSales.toFixed(2)),
    onlineSales: parseFloat(onlineSales.toFixed(2)),
    cardSales: parseFloat(cardSales.toFixed(2)),
    totalDiscounts: parseFloat(totalDiscounts.toFixed(2)),
    totalPayouts: parseFloat(totalPayouts.toFixed(2)),
    expectedCash: parseFloat(expectedCash.toFixed(2)),
    payouts
  };
};

const getCurrentShift = (req, res) => {
  try {
    const shift = db.prepare("SELECT * FROM cash_shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1").get();
    if (!shift) {
      return res.json({ success: true, data: null });
    }
    const stats = computeShiftLiveStats(shift);
    res.json({ success: true, data: { ...shift, ...stats } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

const openShift = (req, res) => {
  const { openingFloat = 0 } = req.body;
  const parsedFloat = Math.max(0, parseFloat(openingFloat) || 0);
  const openedBy = req.user?.email || req.user?.name || 'Admin';

  try {
    const existing = db.prepare("SELECT id FROM cash_shifts WHERE status = 'open' LIMIT 1").get();
    if (existing) {
      return res.status(409).json({ success: false, message: 'A cash register shift is already open. Close it before opening a new one.' });
    }

    const info = db.prepare(
      "INSERT INTO cash_shifts (opened_by, opening_float, status, opened_at) VALUES (?, ?, 'open', datetime('now'))"
    ).run(openedBy, parsedFloat);

    const created = db.prepare('SELECT * FROM cash_shifts WHERE id = ?').get(info.lastInsertRowid);
    const stats = computeShiftLiveStats(created);
    res.json({ success: true, data: { ...created, ...stats } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

const addCashPayout = (req, res) => {
  const { amount, reason } = req.body;
  const parsedAmount = parseFloat(amount);
  if (!parsedAmount || parsedAmount <= 0) {
    return res.status(400).json({ success: false, message: 'Payout amount must be greater than 0.' });
  }
  if (!reason || !reason.trim()) {
    return res.status(400).json({ success: false, message: 'Reason is required for cash payout / petty expense.' });
  }

  try {
    const shift = db.prepare("SELECT * FROM cash_shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1").get();
    if (!shift) {
      return res.status(400).json({ success: false, message: 'No active open shift. Open a shift first.' });
    }

    const recordedBy = req.user?.email || req.user?.name || 'Admin';
    db.prepare(
      'INSERT INTO cash_payouts (shift_id, amount, reason, recorded_by) VALUES (?, ?, ?, ?)'
    ).run(shift.id, parsedAmount, reason.trim(), recordedBy);

    const stats = computeShiftLiveStats(shift);
    res.json({ success: true, data: { ...shift, ...stats } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

const closeShift = (req, res) => {
  const { actualCountedCash, notes = '' } = req.body;
  const counted = parseFloat(actualCountedCash);
  if (isNaN(counted) || counted < 0) {
    return res.status(400).json({ success: false, message: 'Valid counted drawer cash amount is required.' });
  }

  try {
    const shift = db.prepare("SELECT * FROM cash_shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1").get();
    if (!shift) {
      return res.status(404).json({ success: false, message: 'No open shift found to close.' });
    }

    const stats = computeShiftLiveStats(shift);
    const variance = parseFloat((counted - stats.expectedCash).toFixed(2));
    const closedBy = req.user?.email || req.user?.name || 'Admin';

    db.prepare(`
      UPDATE cash_shifts
      SET status = 'closed',
          closed_by = ?,
          closed_at = datetime('now'),
          cash_sales = ?,
          online_sales = ?,
          card_sales = ?,
          total_discounts = ?,
          total_payouts = ?,
          expected_cash = ?,
          actual_counted_cash = ?,
          variance = ?,
          notes = ?
      WHERE id = ?
    `).run(
      closedBy,
      stats.cashSales,
      stats.onlineSales,
      stats.cardSales,
      stats.totalDiscounts,
      stats.totalPayouts,
      stats.expectedCash,
      counted,
      variance,
      notes.trim(),
      shift.id
    );

    const closedShift = db.prepare('SELECT * FROM cash_shifts WHERE id = ?').get(shift.id);
    closedShift.payouts = stats.payouts;

    const settingsRows = db.prepare('SELECT key, value FROM restaurant_settings').all();
    const settings = {};
    for (const r of settingsRows) settings[r.key] = r.value;

    res.json({
      success: true,
      data: closedShift,
      ownerContacts: {
        owner_whatsapp: settings.owner_whatsapp || '',
        owner_email: settings.owner_email || '',
        whatsapp_country_code: settings.whatsapp_country_code || '91',
        restaurant_name: settings.restaurant_name || 'Yummy Bites'
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

const getShiftHistory = (req, res) => {
  try {
    const shifts = db.prepare("SELECT * FROM cash_shifts WHERE status = 'closed' ORDER BY id DESC LIMIT 50").all();
    for (const s of shifts) {
      s.payouts = db.prepare('SELECT * FROM cash_payouts WHERE shift_id = ? ORDER BY created_at DESC').all(s.id);
    }
    res.json({ success: true, data: shifts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = {
  getCurrentShift,
  openShift,
  addCashPayout,
  closeShift,
  getShiftHistory
};
