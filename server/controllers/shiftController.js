const db = require('../db');

// Helper: calculate live financial summary since shift opened
const computeShiftLiveStats = (shift) => {
  const billRows = db.prepare(`
    SELECT o.id, o.order_number, o.order_type, o.online_platform, o.payment_method,
           o.subtotal_amount, o.discount_amount, o.tax_amount, o.total_amount, o.updated_at,
           CASE
             WHEN o.order_type = 'takeaway' THEN 'Takeaway'
             WHEN o.order_type = 'delivery' THEN 'Free Home Delivery'
             WHEN t.is_deleted = 1 THEN COALESCE(t.table_number, 'Table ' || o.table_id) || ' (Deleted)'
             ELSE COALESCE(t.table_number, 'Table ' || o.table_id)
           END as table_number
    FROM orders o
    LEFT JOIN tables t ON o.table_id = t.id
    WHERE o.status = 'billed' AND o.is_hidden = 0 AND o.updated_at >= ?
    ORDER BY o.updated_at DESC
  `).all(shift.opened_at);

  let cashSales = 0;
  let onlineSales = 0;
  let cardSales = 0;
  let totalDiscounts = 0;
  let taxCollected = 0;
  let grossSales = 0;

  for (const row of billRows) {
    const pm = String(row.payment_method || 'Cash').toLowerCase();
    const total = Number(row.total_amount) || 0;
    const subtotal = Number(row.subtotal_amount ?? total) || 0;
    const discount = Number(row.discount_amount) || 0;
    const tax = Number(row.tax_amount) || 0;

    grossSales += subtotal;
    totalDiscounts += discount;
    taxCollected += tax;

    if (pm.includes('online') || pm.includes('upi') || pm.includes('qr')) onlineSales += total;
    else if (pm.includes('card')) cardSales += total;
    else cashSales += total;
  }

  const payouts = db.prepare('SELECT * FROM cash_payouts WHERE shift_id = ? ORDER BY created_at DESC').all(shift.id);
  const totalPayouts = payouts.reduce((s, p) => s + (p.amount || 0), 0);
  const totalSales = cashSales + onlineSales + cardSales;
  const expectedCash = (shift.opening_float || 0) + cashSales - totalPayouts;

  return {
    billCount: billRows.length,
    bills: billRows,
    grossSales: parseFloat(grossSales.toFixed(2)),
    totalSales: parseFloat(totalSales.toFixed(2)),
    cashSales: parseFloat(cashSales.toFixed(2)),
    onlineSales: parseFloat(onlineSales.toFixed(2)),
    cardSales: parseFloat(cardSales.toFixed(2)),
    totalDiscounts: parseFloat(totalDiscounts.toFixed(2)),
    taxCollected: parseFloat(taxCollected.toFixed(2)),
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
      return res.status(409).json({ success: false, message: 'A cash register shift is already open. Close or restart it before opening another.' });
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

const updateOpeningFloat = (req, res) => {
  const { openingFloat } = req.body;
  const parsedFloat = parseFloat(openingFloat);
  if (isNaN(parsedFloat) || parsedFloat < 0) {
    return res.status(400).json({ success: false, message: 'Valid non-negative opening float is required.' });
  }

  try {
    const shift = db.prepare("SELECT * FROM cash_shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1").get();
    if (!shift) {
      return res.status(404).json({ success: false, message: 'No active open shift found.' });
    }

    db.prepare('UPDATE cash_shifts SET opening_float = ? WHERE id = ?').run(parsedFloat, shift.id);
    const updated = db.prepare('SELECT * FROM cash_shifts WHERE id = ?').get(shift.id);
    const stats = computeShiftLiveStats(updated);
    res.json({ success: true, data: { ...updated, ...stats } });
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

const deleteCashPayout = (req, res) => {
  const payoutId = parseInt(req.params.id, 10);
  try {
    const shift = db.prepare("SELECT * FROM cash_shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1").get();
    if (!shift) {
      return res.status(400).json({ success: false, message: 'Can only delete payouts from an active open shift.' });
    }

    const payout = db.prepare('SELECT id FROM cash_payouts WHERE id = ? AND shift_id = ?').get(payoutId, shift.id);
    if (!payout) {
      return res.status(404).json({ success: false, message: 'Payout entry not found in the active shift.' });
    }

    db.prepare('DELETE FROM cash_payouts WHERE id = ?').run(payoutId);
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

/**
 * Admin: Restart active shift cleanly OR reset the entire cash register module from Shift #1.
 * body: { mode: 'restart_shift' | 'reset_all', openingFloat?: number }
 */
const resetCashRegister = (req, res) => {
  const { mode = 'restart_shift', openingFloat } = req.body;
  const openedBy = req.user?.email || req.user?.name || 'Admin';

  try {
    if (mode === 'reset_all') {
      let freshShift = null;
      db.transaction(() => {
        db.prepare('DELETE FROM cash_payouts').run();
        db.prepare('DELETE FROM cash_shifts').run();
        db.prepare("DELETE FROM sqlite_sequence WHERE name IN ('cash_shifts', 'cash_payouts')").run();

        if (openingFloat !== undefined && openingFloat !== '' && !isNaN(parseFloat(openingFloat))) {
          const parsedFloat = Math.max(0, parseFloat(openingFloat) || 0);
          const info = db.prepare(
            "INSERT INTO cash_shifts (opened_by, opening_float, status, opened_at) VALUES (?, ?, 'open', datetime('now'))"
          ).run(openedBy, parsedFloat);
          freshShift = db.prepare('SELECT * FROM cash_shifts WHERE id = ?').get(info.lastInsertRowid);
        }
      })();

      const data = freshShift ? { ...freshShift, ...computeShiftLiveStats(freshShift) } : null;
      return res.json({
        success: true,
        data,
        message: freshShift
          ? 'Cash register reset & started fresh from Shift #1.'
          : 'Cash register module reset cleanly. Ready to open Shift #1.'
      });
    }

    // mode === 'restart_shift': discard/reset active open shift payouts and reset its opening timestamp & float
    const openShiftRow = db.prepare("SELECT * FROM cash_shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1").get();
    const parsedFloat = openingFloat !== undefined && openingFloat !== ''
      ? Math.max(0, parseFloat(openingFloat) || 0)
      : (openShiftRow?.opening_float || 1000);

    let activeShift;
    db.transaction(() => {
      if (openShiftRow) {
        db.prepare('DELETE FROM cash_payouts WHERE shift_id = ?').run(openShiftRow.id);
        db.prepare(
          "UPDATE cash_shifts SET opened_by = ?, opening_float = ?, opened_at = datetime('now'), notes = '' WHERE id = ?"
        ).run(openedBy, parsedFloat, openShiftRow.id);
        activeShift = db.prepare('SELECT * FROM cash_shifts WHERE id = ?').get(openShiftRow.id);
      } else {
        const info = db.prepare(
          "INSERT INTO cash_shifts (opened_by, opening_float, status, opened_at) VALUES (?, ?, 'open', datetime('now'))"
        ).run(openedBy, parsedFloat);
        activeShift = db.prepare('SELECT * FROM cash_shifts WHERE id = ?').get(info.lastInsertRowid);
      }
    })();

    const stats = computeShiftLiveStats(activeShift);
    res.json({
      success: true,
      data: { ...activeShift, ...stats },
      message: `Shift #${activeShift.id} restarted fresh with ₹${parsedFloat} opening float.`
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

const deleteShiftHistoryItem = (req, res) => {
  const shiftId = parseInt(req.params.id, 10);
  try {
    const existing = db.prepare("SELECT id FROM cash_shifts WHERE id = ? AND status = 'closed'").get(shiftId);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Closed shift Z-Report not found.' });
    }
    db.transaction(() => {
      db.prepare('DELETE FROM cash_payouts WHERE shift_id = ?').run(shiftId);
      db.prepare('DELETE FROM cash_shifts WHERE id = ?').run(shiftId);
    })();
    res.json({ success: true, message: `Shift #${shiftId} Z-Report removed.` });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = {
  getCurrentShift,
  openShift,
  updateOpeningFloat,
  addCashPayout,
  deleteCashPayout,
  closeShift,
  getShiftHistory,
  resetCashRegister,
  deleteShiftHistoryItem
};
