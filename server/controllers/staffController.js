const db = require('../db');
const { checkQuota } = require('../utils/restaurantConfig');

const getTodayIST = () => {
  const d = new Date();
  const utc = d.getTime() + (d.getTimezoneOffset() * 60000);
  const ist = new Date(utc + (3600000 * 5.5));
  return ist.toISOString().split('T')[0];
};

const VALID_ADJUSTMENT_TYPES = new Set(['advance', 'deduction', 'bonus']);
const VALID_ATTENDANCE = new Set(['present', 'absent', 'half_day', 'leave']);

// ── Shared Payroll Calculation Helper ────────────────────────────────────────
const computeStaffMonthPayroll = ({ staffRow, month, daysInMonth, paidLeave = false }) => {
  const attendanceRows = db.prepare(`
    SELECT status, COUNT(*) as count
    FROM staff_attendance
    WHERE staff_id = ? AND date LIKE ?
    GROUP BY status
  `).all(staffRow.id, `${month}%`);

  const statusMap = {};
  for (const r of attendanceRows) {
    statusMap[r.status] = r.count;
  }

  const presentDays = statusMap.present || 0;
  const absentDays = statusMap.absent || 0;
  const halfDays = statusMap.half_day || 0;
  const leaveDays = statusMap.leave || 0;

  const overtimeRow = db.prepare(`
    SELECT
      COALESCE(SUM(hours), 0) as total_hours,
      COALESCE(SUM(total_charges), 0) as total_charges
    FROM staff_overtime
    WHERE staff_id = ? AND date LIKE ?
  `).get(staffRow.id, `${month}%`);

  const otHours = parseFloat((overtimeRow?.total_hours || 0).toFixed(2));
  const otCharges = parseFloat((overtimeRow?.total_charges || 0).toFixed(2));

  const adjRows = db.prepare(`
    SELECT type, COALESCE(SUM(amount), 0) as total
    FROM staff_adjustments
    WHERE staff_id = ? AND month = ?
    GROUP BY type
  `).all(staffRow.id, month);

  const adjMap = { advance: 0, deduction: 0, bonus: 0 };
  for (const a of adjRows) {
    if (adjMap[a.type] !== undefined) adjMap[a.type] = parseFloat((a.total || 0).toFixed(2));
  }

  const divisor = daysInMonth > 0 ? daysInMonth : 30;
  const dailyRate = parseFloat(((staffRow.salary_per_month || 0) / divisor).toFixed(2));
  const payableDays = presentDays + (halfDays * 0.5) + (paidLeave ? leaveDays : 0);
  const basePayEarned = Math.round(payableDays * dailyRate);
  const totalPayable = Math.max(
    0,
    Math.round(basePayEarned + otCharges + adjMap.bonus - adjMap.advance - adjMap.deduction)
  );

  const payout = db.prepare(
    'SELECT * FROM staff_payroll_payouts WHERE staff_id = ? AND month = ?'
  ).get(staffRow.id, month);

  return {
    staff_id: staffRow.id,
    name: staffRow.name,
    role: staffRow.role,
    is_active: staffRow.is_active,
    default_shift: staffRow.default_shift || 'Full Day',
    shift_timing: staffRow.shift_timing || '10:00 AM - 10:00 PM',
    weekly_off: staffRow.weekly_off || 'None',
    mobile_number: staffRow.mobile_number,
    alt_number: staffRow.alt_number,
    address: staffRow.address,
    salary_per_month: staffRow.salary_per_month || 0,
    daily_rate: dailyRate,
    days_in_month: daysInMonth,
    present_days: presentDays,
    absent_days: absentDays,
    half_days: halfDays,
    leave_days: leaveDays,
    payable_days: payableDays,
    overtime_hours: otHours,
    overtime_charges: otCharges,
    bonuses_total: adjMap.bonus,
    advances_total: adjMap.advance,
    deductions_total: adjMap.deduction,
    base_pay_earned: basePayEarned,
    total_payable: totalPayable,
    payout_status: payout ? 'paid' : 'pending',
    payout: payout || null
  };
};

// ── Staff CRUD ───────────────────────────────────────────────────────────────

const getAllStaff = (req, res) => {
  try {
    const { active } = req.query;
    const currentMonth = getTodayIST().slice(0, 7);
    let query = `
      SELECT s.*,
        (SELECT COUNT(*) FROM staff_attendance sa WHERE sa.staff_id = s.id AND sa.status = 'present' AND sa.date LIKE ?) as month_present,
        (SELECT COUNT(*) FROM staff_attendance sa WHERE sa.staff_id = s.id AND sa.status = 'present') as total_present,
        (SELECT COUNT(*) FROM staff_attendance sa WHERE sa.staff_id = s.id AND sa.status = 'absent') as total_absent,
        (SELECT COALESCE(SUM(so.total_charges), 0) FROM staff_overtime so WHERE so.staff_id = s.id) as total_overtime_charges,
        (SELECT COALESCE(SUM(so.hours), 0) FROM staff_overtime so WHERE so.staff_id = s.id) as total_overtime_hours,
        (SELECT COALESCE(SUM(sj.amount), 0) FROM staff_adjustments sj WHERE sj.staff_id = s.id AND sj.type = 'advance' AND sj.month = ?) as month_advances
      FROM staff s
    `;
    const params = [`${currentMonth}%`, currentMonth];
    if (active === 'true') {
      query += ' WHERE s.is_active = 1';
    }
    query += ' ORDER BY s.is_active DESC, s.name ASC';

    const staffList = db.prepare(query).all(...params);
    res.json({ success: true, data: staffList });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getStaffById = (req, res) => {
  try {
    const { id } = req.params;
    const staff = db.prepare('SELECT * FROM staff WHERE id = ?').get(id);
    if (!staff) {
      return res.status(404).json({ success: false, message: 'Staff member not found' });
    }
    const recentAttendance = db.prepare(
      'SELECT * FROM staff_attendance WHERE staff_id = ? ORDER BY date DESC LIMIT 30'
    ).all(id);
    const recentOvertime = db.prepare(
      'SELECT * FROM staff_overtime WHERE staff_id = ? ORDER BY date DESC LIMIT 20'
    ).all(id);
    const recentAdjustments = db.prepare(
      'SELECT * FROM staff_adjustments WHERE staff_id = ? ORDER BY date DESC, id DESC LIMIT 20'
    ).all(id);

    res.json({
      success: true,
      data: { ...staff, recentAttendance, recentOvertime, recentAdjustments }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const createStaff = (req, res) => {
  try {
    const {
      name,
      role = 'Staff',
      mobile_number,
      alt_number = '',
      address = '',
      salary_per_month = 0,
      joined_date,
      default_shift = 'Full Day',
      shift_timing = '10:00 AM - 10:00 PM',
      weekly_off = 'None'
    } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Staff name is required.' });
    }
    if (!mobile_number || !mobile_number.trim()) {
      return res.status(400).json({ success: false, message: 'Mobile number is required.' });
    }

    const quota = checkQuota(db, {
      limitField: 'maxStaff',
      usageField: 'staff',
      label: 'Staff Roster'
    });
    if (!quota.allowed) {
      return res.status(403).json({
        success: false,
        code: 'QUOTA_EXCEEDED',
        message: quota.message,
        quota
      });
    }

    const effectiveJoinedDate = joined_date || getTodayIST();
    const info = db.prepare(`
      INSERT INTO staff (
        name, role, mobile_number, alt_number, address,
        salary_per_month, joined_date, default_shift, shift_timing, weekly_off
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      name.trim(),
      role.trim() || 'Staff',
      mobile_number.trim(),
      (alt_number || '').trim(),
      (address || '').trim(),
      Math.max(0, parseFloat(salary_per_month) || 0),
      effectiveJoinedDate,
      (default_shift || 'Full Day').trim(),
      (shift_timing || '10:00 AM - 10:00 PM').trim(),
      (weekly_off || 'None').trim()
    );

    const created = db.prepare('SELECT * FROM staff WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ success: true, data: created });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const updateStaff = (req, res) => {
  try {
    const { id } = req.params;
    const {
      name,
      role,
      mobile_number,
      alt_number,
      address,
      salary_per_month,
      is_active,
      joined_date,
      default_shift,
      shift_timing,
      weekly_off
    } = req.body;

    const existing = db.prepare('SELECT * FROM staff WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Staff member not found' });
    }

    db.prepare(`
      UPDATE staff SET
        name = COALESCE(?, name),
        role = COALESCE(?, role),
        mobile_number = COALESCE(?, mobile_number),
        alt_number = COALESCE(?, alt_number),
        address = COALESCE(?, address),
        salary_per_month = COALESCE(?, salary_per_month),
        is_active = COALESCE(?, is_active),
        joined_date = COALESCE(?, joined_date),
        default_shift = COALESCE(?, default_shift),
        shift_timing = COALESCE(?, shift_timing),
        weekly_off = COALESCE(?, weekly_off),
        updated_at = datetime('now')
      WHERE id = ?
    `).run(
      name ? name.trim() : null,
      role ? role.trim() : null,
      mobile_number ? mobile_number.trim() : null,
      alt_number !== undefined ? alt_number.trim() : null,
      address !== undefined ? address.trim() : null,
      salary_per_month !== undefined ? Math.max(0, parseFloat(salary_per_month) || 0) : null,
      is_active !== undefined ? (is_active ? 1 : 0) : null,
      joined_date || null,
      default_shift !== undefined ? String(default_shift).trim() : null,
      shift_timing !== undefined ? String(shift_timing).trim() : null,
      weekly_off !== undefined ? String(weekly_off).trim() : null,
      id
    );

    const updated = db.prepare('SELECT * FROM staff WHERE id = ?').get(id);
    res.json({ success: true, data: updated });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const deleteStaff = (req, res) => {
  try {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM staff WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Staff member not found' });
    }

    db.prepare('DELETE FROM staff WHERE id = ?').run(id);
    res.json({ success: true, message: `Staff member ${existing.name} deleted successfully.` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── Daily & Monthly Attendance ───────────────────────────────────────────────

const getDailyAttendance = (req, res) => {
  try {
    const date = req.query.date || getTodayIST();
    const staffAttendance = db.prepare(`
      SELECT
        s.id as staff_id,
        s.name,
        s.role,
        s.mobile_number,
        s.salary_per_month,
        s.is_active,
        COALESCE(s.default_shift, 'Full Day') as default_shift,
        COALESCE(s.shift_timing, '10:00 AM - 10:00 PM') as shift_timing,
        COALESCE(s.weekly_off, 'None') as weekly_off,
        COALESCE(sa.status, 'unmarked') as status,
        COALESCE(NULLIF(sa.shift_label, ''), s.default_shift, 'Full Day') as shift_label,
        COALESCE(sa.check_in, '') as check_in,
        COALESCE(sa.check_out, '') as check_out,
        COALESCE(sa.notes, '') as notes,
        sa.id as attendance_id,
        CASE WHEN sa.id IS NOT NULL THEN 1 ELSE 0 END as is_saved
      FROM staff s
      LEFT JOIN staff_attendance sa ON s.id = sa.staff_id AND sa.date = ?
      WHERE s.is_active = 1
      ORDER BY s.name ASC
    `).all(date);

    const summary = {
      total: staffAttendance.length,
      present: staffAttendance.filter(s => s.status === 'present').length,
      absent: staffAttendance.filter(s => s.status === 'absent').length,
      half_day: staffAttendance.filter(s => s.status === 'half_day').length,
      leave: staffAttendance.filter(s => s.status === 'leave').length,
      unmarked: staffAttendance.filter(s => s.status === 'unmarked').length,
      savedCount: staffAttendance.filter(s => s.is_saved === 1).length
    };

    res.json({ success: true, date, data: staffAttendance, summary });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const markAttendance = (req, res) => {
  try {
    const { date = getTodayIST(), records = [] } = req.body;
    if (!Array.isArray(records) || !records.length) {
      return res.status(400).json({ success: false, message: 'No attendance records provided.' });
    }

    const upsertStmt = db.prepare(`
      INSERT INTO staff_attendance (staff_id, date, status, shift_label, check_in, check_out, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(staff_id, date) DO UPDATE SET
        status = excluded.status,
        shift_label = excluded.shift_label,
        check_in = excluded.check_in,
        check_out = excluded.check_out,
        notes = excluded.notes
    `);

    db.transaction(() => {
      for (const rec of records) {
        const st = VALID_ATTENDANCE.has(rec.status) ? rec.status : 'present';
        upsertStmt.run(
          rec.staff_id || rec.staffId,
          date,
          st,
          rec.shift_label || rec.shiftLabel || '',
          rec.check_in || rec.checkIn || '',
          rec.check_out || rec.checkOut || '',
          rec.notes || ''
        );
      }
    })();

    res.json({ success: true, message: `Attendance saved for ${date}.` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getMonthlyAttendanceGrid = (req, res) => {
  try {
    const month = req.query.month || getTodayIST().slice(0, 7);
    const [yearStr, monthStr] = month.split('-');
    const daysInMonth = new Date(parseInt(yearStr), parseInt(monthStr), 0).getDate() || 30;

    const staffList = db.prepare(`
      SELECT DISTINCT s.*
      FROM staff s
      LEFT JOIN staff_attendance sa ON sa.staff_id = s.id AND sa.date LIKE ?
      WHERE s.is_active = 1 OR sa.id IS NOT NULL
      ORDER BY s.is_active DESC, s.name ASC
    `).all(`${month}%`);

    const rows = db.prepare(`
      SELECT staff_id, date, status, shift_label
      FROM staff_attendance
      WHERE date LIKE ?
    `).all(`${month}%`);

    const byStaff = new Map();
    for (const r of rows) {
      if (!byStaff.has(r.staff_id)) byStaff.set(r.staff_id, {});
      const dayKey = r.date.slice(8, 10);
      byStaff.get(r.staff_id)[dayKey] = { status: r.status, shift: r.shift_label || '' };
    }

    const staffRows = staffList.map(s => ({
      staff_id: s.id,
      name: s.name,
      role: s.role,
      default_shift: s.default_shift || 'Full Day',
      weekly_off: s.weekly_off || 'None',
      days: byStaff.get(s.id) || {}
    }));

    res.json({ success: true, month, daysInMonth, data: staffRows });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── Overtime Management ──────────────────────────────────────────────────────

const getOvertimeRecords = (req, res) => {
  try {
    const { date, month, staff_id } = req.query;
    let query = `
      SELECT so.*, s.name as staff_name, s.role as staff_role, s.salary_per_month
      FROM staff_overtime so
      JOIN staff s ON so.staff_id = s.id
      WHERE 1=1
    `;
    const params = [];

    if (date) {
      query += ' AND so.date = ?';
      params.push(date);
    }
    if (month) {
      query += ' AND so.date LIKE ?';
      params.push(`${month}%`);
    }
    if (staff_id) {
      query += ' AND so.staff_id = ?';
      params.push(staff_id);
    }

    query += ' ORDER BY so.date DESC, so.id DESC';
    const records = db.prepare(query).all(...params);

    const totalHours = records.reduce((sum, r) => sum + (r.hours || 0), 0);
    const totalCharges = records.reduce((sum, r) => sum + (r.total_charges || 0), 0);

    res.json({
      success: true,
      data: records,
      summary: { totalHours, totalCharges, totalRecords: records.length }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const addOvertime = (req, res) => {
  try {
    const {
      staff_id,
      date = getTodayIST(),
      hours = 0,
      hourly_rate = 0,
      total_charges,
      reason = ''
    } = req.body;

    if (!staff_id) {
      return res.status(400).json({ success: false, message: 'Staff member is required.' });
    }

    const parsedHours = parseFloat(hours) || 0;
    const parsedHourlyRate = parseFloat(hourly_rate) || 0;
    if (parsedHours <= 0) {
      return res.status(400).json({ success: false, message: 'Overtime hours must be greater than 0.' });
    }

    const effectiveCharges = total_charges !== undefined && total_charges !== null && total_charges !== ''
      ? Math.max(0, parseFloat(total_charges) || 0)
      : parseFloat((parsedHours * parsedHourlyRate).toFixed(2));

    const info = db.prepare(`
      INSERT INTO staff_overtime (staff_id, date, hours, hourly_rate, total_charges, reason)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      staff_id,
      date,
      parsedHours,
      parsedHourlyRate,
      effectiveCharges,
      reason.trim()
    );

    const record = db.prepare(`
      SELECT so.*, s.name as staff_name, s.role as staff_role
      FROM staff_overtime so
      JOIN staff s ON so.staff_id = s.id
      WHERE so.id = ?
    `).get(info.lastInsertRowid);

    res.status(201).json({ success: true, data: record });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const deleteOvertime = (req, res) => {
  try {
    const { id } = req.params;
    db.prepare('DELETE FROM staff_overtime WHERE id = ?').run(id);
    res.json({ success: true, message: 'Overtime record deleted.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── Advances, Deductions & Bonuses ───────────────────────────────────────────

const getAdjustments = (req, res) => {
  try {
    const { month, staff_id, type } = req.query;
    let query = `
      SELECT sa.*, s.name as staff_name, s.role as staff_role
      FROM staff_adjustments sa
      JOIN staff s ON sa.staff_id = s.id
      WHERE 1=1
    `;
    const params = [];
    if (month) {
      query += ' AND sa.month = ?';
      params.push(month);
    }
    if (staff_id) {
      query += ' AND sa.staff_id = ?';
      params.push(staff_id);
    }
    if (type && VALID_ADJUSTMENT_TYPES.has(type)) {
      query += ' AND sa.type = ?';
      params.push(type);
    }
    query += ' ORDER BY sa.date DESC, sa.id DESC';

    const rows = db.prepare(query).all(...params);
    const summary = {
      totalAdvances: rows.filter(r => r.type === 'advance').reduce((s, r) => s + r.amount, 0),
      totalDeductions: rows.filter(r => r.type === 'deduction').reduce((s, r) => s + r.amount, 0),
      totalBonuses: rows.filter(r => r.type === 'bonus').reduce((s, r) => s + r.amount, 0)
    };
    res.json({ success: true, data: rows, summary });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const addAdjustment = (req, res) => {
  try {
    const { staff_id, type, amount, date = getTodayIST(), reason = '' } = req.body;
    if (!staff_id) {
      return res.status(400).json({ success: false, message: 'Staff member is required.' });
    }
    if (!VALID_ADJUSTMENT_TYPES.has(type)) {
      return res.status(400).json({ success: false, message: 'Type must be advance, deduction, or bonus.' });
    }
    const parsedAmount = parseFloat(amount);
    if (!parsedAmount || parsedAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Amount must be greater than 0.' });
    }
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ success: false, message: 'Reason is required for payroll adjustments.' });
    }

    const staff = db.prepare('SELECT id FROM staff WHERE id = ?').get(staff_id);
    if (!staff) {
      return res.status(404).json({ success: false, message: 'Staff member not found.' });
    }

    const cleanDate = String(date).trim();
    const month = cleanDate.slice(0, 7);
    const recordedBy = req.user?.email || req.user?.name || 'Admin';

    const info = db.prepare(`
      INSERT INTO staff_adjustments (staff_id, month, date, type, amount, reason, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(staff_id, month, cleanDate, type, parseFloat(parsedAmount.toFixed(2)), reason.trim(), recordedBy);

    const created = db.prepare(`
      SELECT sa.*, s.name as staff_name, s.role as staff_role
      FROM staff_adjustments sa
      JOIN staff s ON sa.staff_id = s.id
      WHERE sa.id = ?
    `).get(info.lastInsertRowid);

    res.status(201).json({ success: true, data: created });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const deleteAdjustment = (req, res) => {
  try {
    const { id } = req.params;
    const info = db.prepare('DELETE FROM staff_adjustments WHERE id = ?').run(id);
    if (info.changes === 0) {
      return res.status(404).json({ success: false, message: 'Adjustment record not found.' });
    }
    res.json({ success: true, message: 'Adjustment deleted.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ── Monthly Payroll Summary & Settlement ─────────────────────────────────────

const getMonthRosterSummary = (req, res) => {
  try {
    const month = req.query.month || getTodayIST().slice(0, 7);
    const paidLeave = String(req.query.paidLeave || 'false').toLowerCase() === 'true';
    const [yearStr, monthStr] = month.split('-');
    const year = parseInt(yearStr);
    const monthNum = parseInt(monthStr);
    const daysInMonth = new Date(year, monthNum, 0).getDate() || 30;

    // Include active staff AND any inactive staff with activity in this month
    const staffList = db.prepare(`
      SELECT DISTINCT s.*
      FROM staff s
      LEFT JOIN staff_attendance sa ON sa.staff_id = s.id AND sa.date LIKE ?
      LEFT JOIN staff_overtime so ON so.staff_id = s.id AND so.date LIKE ?
      LEFT JOIN staff_adjustments sj ON sj.staff_id = s.id AND sj.month = ?
      LEFT JOIN staff_payroll_payouts sp ON sp.staff_id = s.id AND sp.month = ?
      WHERE s.is_active = 1 OR sa.id IS NOT NULL OR so.id IS NOT NULL OR sj.id IS NOT NULL OR sp.id IS NOT NULL
      ORDER BY s.is_active DESC, s.name ASC
    `).all(`${month}%`, `${month}%`, month, month);

    const summary = staffList.map(s =>
      computeStaffMonthPayroll({ staffRow: s, month, daysInMonth, paidLeave })
    );

    const grandTotals = {
      totalStaff: summary.length,
      totalBaseSalary: summary.reduce((acc, s) => acc + (s.salary_per_month || 0), 0),
      totalBaseEarned: summary.reduce((acc, s) => acc + s.base_pay_earned, 0),
      totalOvertimeCharges: summary.reduce((acc, s) => acc + s.overtime_charges, 0),
      totalOvertimeHours: summary.reduce((acc, s) => acc + s.overtime_hours, 0),
      totalBonuses: summary.reduce((acc, s) => acc + s.bonuses_total, 0),
      totalAdvances: summary.reduce((acc, s) => acc + s.advances_total, 0),
      totalDeductions: summary.reduce((acc, s) => acc + s.deductions_total, 0),
      totalPayable: summary.reduce((acc, s) => acc + s.total_payable, 0),
      totalPaidOut: summary.filter(s => s.payout_status === 'paid').reduce((acc, s) => acc + (s.payout?.net_paid || 0), 0),
      paidCount: summary.filter(s => s.payout_status === 'paid').length
    };

    res.json({
      success: true,
      month,
      daysInMonth,
      paidLeave,
      summary,
      grandTotals
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const payStaffSalary = (req, res) => {
  try {
    const {
      staff_id,
      month = getTodayIST().slice(0, 7),
      payment_method = 'Cash',
      reference_note = '',
      paidLeave = false
    } = req.body;

    if (!staff_id || !/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ success: false, message: 'Valid staff_id and month (YYYY-MM) are required.' });
    }

    const staff = db.prepare('SELECT * FROM staff WHERE id = ?').get(staff_id);
    if (!staff) {
      return res.status(404).json({ success: false, message: 'Staff member not found.' });
    }

    const existing = db.prepare(
      'SELECT id FROM staff_payroll_payouts WHERE staff_id = ? AND month = ?'
    ).get(staff_id, month);
    if (existing) {
      return res.status(409).json({ success: false, message: `Salary for ${month} has already been settled for ${staff.name}.` });
    }

    const [y, m] = month.split('-');
    const daysInMonth = new Date(parseInt(y), parseInt(m), 0).getDate() || 30;
    const calc = computeStaffMonthPayroll({ staffRow: staff, month, daysInMonth, paidLeave: Boolean(paidLeave) });
    const paidBy = req.user?.email || req.user?.name || 'Admin';

    const info = db.prepare(`
      INSERT INTO staff_payroll_payouts (
        staff_id, month, gross_earned, overtime_pay, bonuses, advances, deductions,
        net_paid, payment_method, reference_note, paid_by, paid_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `).run(
      staff.id,
      month,
      calc.base_pay_earned,
      calc.overtime_charges,
      calc.bonuses_total,
      calc.advances_total,
      calc.deductions_total,
      calc.total_payable,
      payment_method || 'Cash',
      (reference_note || '').trim(),
      paidBy
    );

    const created = db.prepare('SELECT * FROM staff_payroll_payouts WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ success: true, data: created, message: `Salary settled for ${staff.name} (${month}).` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const voidStaffPayout = (req, res) => {
  try {
    const { id } = req.params;
    const info = db.prepare('DELETE FROM staff_payroll_payouts WHERE id = ?').run(id);
    if (info.changes === 0) {
      return res.status(404).json({ success: false, message: 'Salary payout record not found.' });
    }
    res.json({ success: true, message: 'Salary payout marked unpaid / voided.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getAllStaff,
  getStaffById,
  createStaff,
  updateStaff,
  deleteStaff,
  getDailyAttendance,
  markAttendance,
  getMonthlyAttendanceGrid,
  getOvertimeRecords,
  addOvertime,
  deleteOvertime,
  getAdjustments,
  addAdjustment,
  deleteAdjustment,
  getMonthRosterSummary,
  payStaffSalary,
  voidStaffPayout
};
