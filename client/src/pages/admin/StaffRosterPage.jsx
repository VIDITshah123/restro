import { useState, useEffect, useMemo, useCallback } from 'react';
import { useOutletContext } from 'react-router-dom';
import api from '../../api';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Users, UserPlus, Calendar, Clock, DollarSign, Plus, Edit2, Trash2,
  CheckCircle2, XCircle, AlertCircle, Download, Search, Phone, MapPin,
  CalendarDays, ChevronLeft, ChevronRight, Briefcase, Wallet, Gift,
  MinusCircle, Printer, MessageCircle, Grid, ListFilter, RotateCcw,
  Sun, ShieldAlert
} from 'lucide-react';
import * as XLSX from 'xlsx';
import AppDialog, { useDialog } from '../../components/AppDialog';

const ROLES = [
  'Head Chef', 'Assistant Chef', 'Line Cook', 'Waiter',
  'Captain / Head Waiter', 'Bartender', 'Cashier', 'Manager', 'Cleaning & Utility', 'Other'
];

const SHIFTS = ['Full Day', 'Morning', 'Evening', 'Night', 'Split'];
const WEEKDAYS = ['None', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const PAYMENT_METHODS = ['Cash', 'UPI / Online', 'Bank Transfer', 'Cheque'];

const ATTENDANCE_STATUSES = [
  { key: 'present', short: 'P', label: 'Present', color: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35' },
  { key: 'half_day', short: 'H', label: 'Half Day', color: 'bg-amber-500/15 text-amber-400 border-amber-500/35' },
  { key: 'absent', short: 'A', label: 'Absent', color: 'bg-red-500/15 text-red-400 border-red-500/35' },
  { key: 'leave', short: 'L', label: 'Leave', color: 'bg-blue-500/15 text-blue-400 border-blue-500/35' },
];

const ADJUSTMENT_TYPES = [
  { key: 'advance', label: 'Salary Advance', badge: 'bg-orange-500/15 text-orange-400 border-orange-500/30', sign: '-' },
  { key: 'deduction', label: 'Deduction / Fine', badge: 'bg-red-500/15 text-red-400 border-red-500/30', sign: '-' },
  { key: 'bonus', label: 'Bonus / Incentive', badge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30', sign: '+' },
];

const shiftDateStr = (dateStr, deltaDays) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
};

const getDayOfWeekName = (dateStr) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
};

const StaffRosterPage = () => {
  const { license } = useOutletContext() || {};
  const maxStaffLimit = license?.limits?.maxStaff ?? null;
  const [activeTab, setActiveTab] = useState('attendance'); // 'attendance' | 'directory' | 'overtime' | 'payroll'
  const [attendanceView, setAttendanceView] = useState('daily'); // 'daily' | 'monthly'
  const [staffList, setStaffList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [rolesList, setRolesList] = useState(ROLES);
  const [isOtherRole, setIsOtherRole] = useState(false);
  const [customRoleInput, setCustomRoleInput] = useState('');

  // Date & Month Filters
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));

  // Attendance state
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [attendanceSummary, setAttendanceSummary] = useState({ total: 0, present: 0, absent: 0, half_day: 0, leave: 0, unmarked: 0, savedCount: 0 });
  const [isSavingAttendance, setIsSavingAttendance] = useState(false);
  const [monthlyGrid, setMonthlyGrid] = useState({ daysInMonth: 30, data: [] });

  // Overtime & Adjustments state
  const [overtimeRecords, setOvertimeRecords] = useState([]);
  const [overtimeSummary, setOvertimeSummary] = useState({ totalHours: 0, totalCharges: 0, totalRecords: 0 });
  const [adjustmentRecords, setAdjustmentRecords] = useState([]);
  const [adjustmentSummary, setAdjustmentSummary] = useState({ totalAdvances: 0, totalDeductions: 0, totalBonuses: 0 });
  const [adjustmentTypeFilter, setAdjustmentTypeFilter] = useState('all');

  // Payroll summary state
  const [paidLeaveIncluded, setPaidLeaveIncluded] = useState(false);
  const [payrollSummary, setPayrollSummary] = useState([]);
  const [payrollTotals, setPayrollTotals] = useState({});

  // Filter/Search
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('active'); // 'active' | 'all' | 'inactive'

  // Modals
  const [showStaffModal, setShowStaffModal] = useState(false);
  const [editingStaff, setEditingStaff] = useState(null);
  const [showOvertimeModal, setShowOvertimeModal] = useState(false);
  const [showAdjustmentModal, setShowAdjustmentModal] = useState(false);
  const [payModalRow, setPayModalRow] = useState(null);
  const [slipModalRow, setSlipModalRow] = useState(null);

  // Staff Form state
  const [staffFormData, setStaffFormData] = useState({
    name: '',
    role: 'Waiter',
    mobile_number: '',
    alt_number: '',
    address: '',
    salary_per_month: '',
    joined_date: new Date().toISOString().split('T')[0],
    is_active: 1,
    default_shift: 'Full Day',
    shift_timing: '10:00 AM - 10:00 PM',
    weekly_off: 'None'
  });
  const [staffFormError, setStaffFormError] = useState('');
  const [isSubmittingStaff, setIsSubmittingStaff] = useState(false);

  // Overtime Form state
  const [otFormData, setOtFormData] = useState({
    staff_id: '',
    date: new Date().toISOString().split('T')[0],
    hours: 2,
    hourly_rate: 100,
    total_charges: '',
    reason: 'Evening rush / peak hours'
  });
  const [otFormError, setOtFormError] = useState('');
  const [isSubmittingOt, setIsSubmittingOt] = useState(false);

  // Adjustment Form state
  const [adjFormData, setAdjFormData] = useState({
    staff_id: '',
    type: 'advance',
    amount: '',
    date: new Date().toISOString().split('T')[0],
    reason: ''
  });
  const [adjFormError, setAdjFormError] = useState('');
  const [isSubmittingAdj, setIsSubmittingAdj] = useState(false);

  // Pay Salary Form state
  const [payForm, setPayForm] = useState({ payment_method: 'Cash', reference_note: '' });
  const [isSubmittingPay, setIsSubmittingPay] = useState(false);

  const { showAlert, showConfirm, dialogState, closeDialog } = useDialog();

  // ── Fetchers ────────────────────────────────────────────────────────────────
  const fetchStaff = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get('/staff');
      const data = res.data?.data || [];
      setStaffList(data);
      const customExistingRoles = Array.from(new Set(data.map(s => s.role).filter(r => r && !ROLES.includes(r))));
      if (customExistingRoles.length > 0) {
        setRolesList(prev => [...customExistingRoles, ...prev.filter(r => !customExistingRoles.includes(r))]);
      }
    } catch (err) {
      console.error('Error fetching staff list:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchAttendance = useCallback(async (date) => {
    try {
      const res = await api.get(`/staff/attendance/daily?date=${date}`);
      setAttendanceRecords(res.data?.data || []);
      setAttendanceSummary(res.data?.summary || {});
    } catch (err) {
      console.error('Error fetching attendance:', err);
    }
  }, []);

  const fetchMonthlyGrid = useCallback(async (month) => {
    try {
      const res = await api.get(`/staff/attendance/monthly?month=${month}`);
      setMonthlyGrid({
        daysInMonth: res.data?.daysInMonth || 30,
        data: res.data?.data || []
      });
    } catch (err) {
      console.error('Error fetching monthly grid:', err);
    }
  }, []);

  const fetchOvertime = useCallback(async (month) => {
    try {
      const res = await api.get(`/staff/overtime?month=${month}`);
      setOvertimeRecords(res.data?.data || []);
      setOvertimeSummary(res.data?.summary || {});
    } catch (err) {
      console.error('Error fetching overtime:', err);
    }
  }, []);

  const fetchAdjustments = useCallback(async (month) => {
    try {
      const res = await api.get(`/staff/adjustments?month=${month}`);
      setAdjustmentRecords(res.data?.data || []);
      setAdjustmentSummary(res.data?.summary || {});
    } catch (err) {
      console.error('Error fetching adjustments:', err);
    }
  }, []);

  const fetchPayroll = useCallback(async (month, includePaidLeave = paidLeaveIncluded) => {
    try {
      const res = await api.get(`/staff/roster/summary?month=${month}&paidLeave=${includePaidLeave}`);
      setPayrollSummary(res.data?.summary || []);
      setPayrollTotals(res.data?.grandTotals || {});
    } catch (err) {
      console.error('Error fetching payroll summary:', err);
    }
  }, [paidLeaveIncluded]);

  useEffect(() => {
    fetchStaff();
  }, [fetchStaff]);

  useEffect(() => {
    if (activeTab === 'attendance') {
      if (attendanceView === 'daily') fetchAttendance(selectedDate);
      else fetchMonthlyGrid(selectedMonth);
    } else if (activeTab === 'overtime') {
      fetchOvertime(selectedMonth);
      fetchAdjustments(selectedMonth);
    } else if (activeTab === 'payroll') {
      fetchPayroll(selectedMonth, paidLeaveIncluded);
    }
  }, [activeTab, attendanceView, selectedDate, selectedMonth, paidLeaveIncluded, fetchAttendance, fetchMonthlyGrid, fetchOvertime, fetchAdjustments, fetchPayroll]);

  // ── Attendance Handlers ─────────────────────────────────────────────────────
  const handleStatusChange = (staffId, newStatus) => {
    setAttendanceRecords(prev => prev.map(rec => (
      rec.staff_id === staffId ? { ...rec, status: newStatus } : rec
    )));
  };

  const handleAttendanceFieldChange = (staffId, field, value) => {
    setAttendanceRecords(prev => prev.map(rec => (
      rec.staff_id === staffId ? { ...rec, [field]: value } : rec
    )));
  };

  const saveAttendance = async () => {
    setIsSavingAttendance(true);
    try {
      const payload = {
        date: selectedDate,
        records: attendanceRecords.map(r => ({
          staff_id: r.staff_id,
          status: r.status === 'unmarked' ? 'present' : r.status,
          shift_label: r.shift_label || r.default_shift || 'Full Day',
          check_in: r.check_in || '',
          check_out: r.check_out || '',
          notes: r.notes || ''
        }))
      };
      await api.post('/staff/attendance/daily', payload);
      await showAlert(`Attendance saved for ${selectedDate}!`, { title: 'Saved' });
      fetchAttendance(selectedDate);
      fetchStaff();
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to save attendance', { title: 'Error', danger: true });
    } finally {
      setIsSavingAttendance(false);
    }
  };

  const markAllAs = (status) => {
    setAttendanceRecords(prev => prev.map(rec => ({ ...rec, status })));
  };

  // ── Staff Add / Edit / Delete ───────────────────────────────────────────────
  const openAddStaff = () => {
    setEditingStaff(null);
    setIsOtherRole(false);
    setCustomRoleInput('');
    setStaffFormData({
      name: '',
      role: rolesList[0] || 'Waiter',
      mobile_number: '',
      alt_number: '',
      address: '',
      salary_per_month: '',
      joined_date: new Date().toISOString().split('T')[0],
      is_active: 1,
      default_shift: 'Full Day',
      shift_timing: '10:00 AM - 10:00 PM',
      weekly_off: 'None'
    });
    setStaffFormError('');
    setShowStaffModal(true);
  };

  const openEditStaff = (staff) => {
    setEditingStaff(staff);
    const roleVal = staff.role || 'Waiter';
    if (!rolesList.includes(roleVal) && roleVal !== 'Other') {
      setRolesList(prev => [roleVal, ...prev.filter(r => r !== roleVal && r !== 'Other'), 'Other']);
    }
    setIsOtherRole(false);
    setCustomRoleInput('');
    setStaffFormData({
      name: staff.name,
      role: roleVal,
      mobile_number: staff.mobile_number || '',
      alt_number: staff.alt_number || '',
      address: staff.address || '',
      salary_per_month: staff.salary_per_month || '',
      joined_date: staff.joined_date || '',
      is_active: staff.is_active !== undefined ? Number(staff.is_active) : 1,
      default_shift: staff.default_shift || 'Full Day',
      shift_timing: staff.shift_timing || '',
      weekly_off: staff.weekly_off || 'None'
    });
    setStaffFormError('');
    setShowStaffModal(true);
  };

  const handleStaffFormSubmit = async (e) => {
    e.preventDefault();
    setStaffFormError('');
    if (!staffFormData.name.trim()) {
      setStaffFormError('Staff name is required.');
      return;
    }
    if (!staffFormData.mobile_number.trim()) {
      setStaffFormError('Mobile number is required.');
      return;
    }

    let resolvedRole = staffFormData.role;
    if (isOtherRole || staffFormData.role === 'Other') {
      if (!customRoleInput.trim()) {
        setStaffFormError('Please specify the custom designation.');
        return;
      }
      resolvedRole = customRoleInput.trim();
      setRolesList(prev => [resolvedRole, ...prev.filter(r => r !== resolvedRole && r !== 'Other'), 'Other']);
    }

    const payload = { ...staffFormData, role: resolvedRole };

    setIsSubmittingStaff(true);
    try {
      if (editingStaff) {
        await api.put(`/staff/${editingStaff.id}`, payload);
        await showAlert(`Staff "${payload.name}" updated successfully.`, { title: 'Updated' });
      } else {
        await api.post('/staff', payload);
        await showAlert(`Staff "${payload.name}" added successfully.`, { title: 'Added' });
      }
      setShowStaffModal(false);
      fetchStaff();
      if (activeTab === 'attendance' && attendanceView === 'daily') fetchAttendance(selectedDate);
    } catch (err) {
      setStaffFormError(err.response?.data?.message || 'Operation failed.');
    } finally {
      setIsSubmittingStaff(false);
    }
  };

  const handleDeleteStaff = async (staff) => {
    const confirmed = await showConfirm(
      `Delete staff member "${staff.name}"? This will remove their attendance, overtime, and adjustment records.`,
      { title: 'Delete Staff', danger: true, confirmLabel: 'Yes, Delete' }
    );
    if (!confirmed) return;

    try {
      await api.delete(`/staff/${staff.id}`);
      await showAlert(`Staff member ${staff.name} deleted.`, { title: 'Deleted' });
      fetchStaff();
      if (activeTab === 'attendance') fetchAttendance(selectedDate);
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to delete staff.', { title: 'Error', danger: true });
    }
  };

  // ── Overtime Add / Delete ───────────────────────────────────────────────────
  const openAddOvertime = (staffId = '') => {
    setOtFormData({
      staff_id: staffId || (staffList[0]?.id || ''),
      date: selectedDate,
      hours: 2,
      hourly_rate: 100,
      total_charges: '',
      reason: 'Evening rush / peak hours'
    });
    setOtFormError('');
    setShowOvertimeModal(true);
  };

  const handleOtFormSubmit = async (e) => {
    e.preventDefault();
    setOtFormError('');
    if (!otFormData.staff_id) return setOtFormError('Please select a staff member.');
    if (!otFormData.hours || parseFloat(otFormData.hours) <= 0) return setOtFormError('Please enter valid overtime hours.');

    setIsSubmittingOt(true);
    try {
      await api.post('/staff/overtime', otFormData);
      await showAlert('Overtime record logged successfully.', { title: 'Overtime Added' });
      setShowOvertimeModal(false);
      fetchOvertime(selectedMonth);
      fetchStaff();
      if (activeTab === 'payroll') fetchPayroll(selectedMonth);
    } catch (err) {
      setOtFormError(err.response?.data?.message || 'Failed to log overtime.');
    } finally {
      setIsSubmittingOt(false);
    }
  };

  const handleDeleteOvertime = async (record) => {
    const confirmed = await showConfirm(
      `Delete overtime of ${record.hours} hrs (₹${record.total_charges}) for ${record.staff_name}?`,
      { title: 'Delete Overtime', danger: true, confirmLabel: 'Delete' }
    );
    if (!confirmed) return;

    try {
      await api.delete(`/staff/overtime/${record.id}`);
      fetchOvertime(selectedMonth);
      fetchStaff();
      if (activeTab === 'payroll') fetchPayroll(selectedMonth);
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to delete overtime.', { title: 'Error', danger: true });
    }
  };

  // ── Adjustments (Advance / Bonus / Deduction) ───────────────────────────────
  const openAddAdjustment = (staffId = '', defaultType = 'advance') => {
    setAdjFormData({
      staff_id: staffId || (staffList[0]?.id || ''),
      type: defaultType,
      amount: '',
      date: selectedDate,
      reason: ''
    });
    setAdjFormError('');
    setShowAdjustmentModal(true);
  };

  const handleAdjFormSubmit = async (e) => {
    e.preventDefault();
    setAdjFormError('');
    if (!adjFormData.staff_id) return setAdjFormError('Please select a staff member.');
    if (!adjFormData.amount || parseFloat(adjFormData.amount) <= 0) return setAdjFormError('Amount must be greater than 0.');
    if (!adjFormData.reason.trim()) return setAdjFormError('Please provide a reason or note.');

    setIsSubmittingAdj(true);
    try {
      await api.post('/staff/adjustments', adjFormData);
      await showAlert('Adjustment recorded successfully.', { title: 'Recorded' });
      setShowAdjustmentModal(false);
      fetchAdjustments(selectedMonth);
      fetchStaff();
      if (activeTab === 'payroll') fetchPayroll(selectedMonth);
    } catch (err) {
      setAdjFormError(err.response?.data?.message || 'Failed to record adjustment.');
    } finally {
      setIsSubmittingAdj(false);
    }
  };

  const handleDeleteAdjustment = async (adj) => {
    const confirmed = await showConfirm(
      `Delete ${adj.type} of ₹${adj.amount} for ${adj.staff_name}?`,
      { title: 'Delete Adjustment', danger: true, confirmLabel: 'Delete' }
    );
    if (!confirmed) return;

    try {
      await api.delete(`/staff/adjustments/${adj.id}`);
      fetchAdjustments(selectedMonth);
      fetchStaff();
      if (activeTab === 'payroll') fetchPayroll(selectedMonth);
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to delete adjustment.', { title: 'Error', danger: true });
    }
  };

  // ── Payroll Settlement & Void ───────────────────────────────────────────────
  const openPayModal = (row) => {
    setPayForm({ payment_method: 'UPI / Online', reference_note: '' });
    setPayModalRow(row);
  };

  const handleConfirmPay = async (e) => {
    e.preventDefault();
    if (!payModalRow) return;
    setIsSubmittingPay(true);
    try {
      await api.post('/staff/payroll/pay', {
        staff_id: payModalRow.staff_id,
        month: selectedMonth,
        payment_method: payForm.payment_method,
        reference_note: payForm.reference_note,
        paidLeave: paidLeaveIncluded
      });
      await showAlert(`Salary ₹${payModalRow.total_payable.toLocaleString()} marked Paid for ${payModalRow.name}.`, { title: 'Salary Settled' });
      setPayModalRow(null);
      fetchPayroll(selectedMonth);
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to settle salary', { title: 'Error', danger: true });
    } finally {
      setIsSubmittingPay(false);
    }
  };

  const handleVoidPayout = async (row) => {
    if (!row.payout?.id) return;
    const confirmed = await showConfirm(
      `Void salary payout for ${row.name} (${selectedMonth}) and revert status to Pending?`,
      { title: 'Void Payout', danger: true, confirmLabel: 'Void Payout' }
    );
    if (!confirmed) return;

    try {
      await api.delete(`/staff/payroll/pay/${row.payout.id}`);
      fetchPayroll(selectedMonth);
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to void payout.', { title: 'Error', danger: true });
    }
  };

  // ── Print & WhatsApp Payslip ────────────────────────────────────────────────
  const buildPayslipText = (row) => {
    const statusText = row.payout_status === 'paid'
      ? `PAID via ${row.payout?.payment_method || 'Cash'}${row.payout?.reference_note ? ` (${row.payout.reference_note})` : ''}`
      : 'PENDING';
    return [
      `*SALARY SLIP — ${selectedMonth}*`,
      `Employee: ${row.name} (${row.role})`,
      `Shift: ${row.default_shift || 'Full Day'}${row.weekly_off && row.weekly_off !== 'None' ? ` · Weekly Off: ${row.weekly_off}` : ''}`,
      `--------------------------------`,
      `Monthly Salary: ₹${row.salary_per_month.toLocaleString()} (₹${row.daily_rate}/day)`,
      `Attendance: ${row.present_days}P / ${row.half_days}H / ${row.absent_days}A / ${row.leave_days}L`,
      `Payable Days: ${row.payable_days} / ${row.days_in_month}`,
      `Base Pay Earned: ₹${row.base_pay_earned.toLocaleString()}`,
      `Overtime (${row.overtime_hours}h): +₹${row.overtime_charges.toLocaleString()}`,
      `Bonuses / Incentives: +₹${row.bonuses_total.toLocaleString()}`,
      `Advances Taken: -₹${row.advances_total.toLocaleString()}`,
      `Deductions / Fines: -₹${row.deductions_total.toLocaleString()}`,
      `--------------------------------`,
      `*NET PAYABLE: ₹${row.total_payable.toLocaleString()}*`,
      `Status: ${statusText}`
    ].join('\n');
  };

  const handlePrintSlip = (row) => {
    const win = window.open('', '_blank', 'width=520,height=700');
    if (!win) return;
    const html = `
      <!doctype html>
      <html>
      <head>
        <title>Salary Slip - ${row.name} (${selectedMonth})</title>
        <style>
          body { font-family: system-ui, -apple-system, sans-serif; padding: 28px; color: #111; max-width: 480px; margin: 0 auto; }
          .hdr { border-bottom: 2px solid #111; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: baseline; }
          .title { font-size: 18px; font-weight: 800; letter-spacing: 0.5px; }
          .sub { font-size: 12px; color: #555; }
          .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; font-size: 12px; margin-bottom: 16px; background: #f8f8f8; padding: 12px; border-radius: 8px; }
          table { width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 18px; }
          th, td { padding: 8px 4px; border-bottom: 1px solid #e5e5e5; text-align: left; }
          td:last-child, th:last-child { text-align: right; font-family: monospace; font-weight: 600; }
          .net { background: #111; color: #fff; padding: 12px 14px; border-radius: 8px; display: flex; justify-content: space-between; font-size: 16px; font-weight: 800; }
          .footer { margin-top: 24px; font-size: 11px; color: #666; display: flex; justify-content: space-between; }
          @media print { body { padding: 12px; } }
        </style>
      </head>
      <body>
        <div class="hdr">
          <div>
            <div class="title">MONTHLY SALARY SLIP</div>
            <div class="sub">Pay Period: ${selectedMonth}</div>
          </div>
          <div class="sub">${row.payout_status === 'paid' ? 'PAID' : 'UNPAID'}</div>
        </div>
        <div class="grid">
          <div><strong>Name:</strong> ${row.name}</div>
          <div><strong>Role:</strong> ${row.role}</div>
          <div><strong>Phone:</strong> ${row.mobile_number || '—'}</div>
          <div><strong>Shift:</strong> ${row.default_shift || 'Full Day'}</div>
          <div><strong>Base Salary:</strong> ₹${row.salary_per_month}</div>
          <div><strong>Attendance:</strong> ${row.present_days}P / ${row.half_days}H / ${row.absent_days}A / ${row.leave_days}L</div>
        </div>
        <table>
          <thead><tr><th>Earnings / Deductions</th><th>Amount</th></tr></thead>
          <tbody>
            <tr><td>Base Pay Earned (${row.payable_days} / ${row.days_in_month} days @ ₹${row.daily_rate}/d)</td><td>₹${row.base_pay_earned}</td></tr>
            <tr><td>Overtime (${row.overtime_hours} hrs)</td><td>+₹${row.overtime_charges}</td></tr>
            <tr><td>Bonuses & Incentives</td><td>+₹${row.bonuses_total}</td></tr>
            <tr><td>Salary Advances Recovered</td><td>-₹${row.advances_total}</td></tr>
            <tr><td>Deductions / Penalties</td><td>-₹${row.deductions_total}</td></tr>
          </tbody>
        </table>
        <div class="net">
          <span>NET PAYABLE</span>
          <span>₹${row.total_payable.toLocaleString()}</span>
        </div>
        <div class="footer">
          <span>${row.payout_status === 'paid' ? `Settled via ${row.payout?.payment_method || 'Cash'}${row.payout?.reference_note ? ` (${row.payout.reference_note})` : ''}` : 'Settlement Pending'}</span>
          <span>Authorized Signatory</span>
        </div>
        <script>window.onload = () => { window.print(); };</script>
      </body>
      </html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  const handleWhatsAppSlip = (row) => {
    const cleanPhone = String(row.mobile_number || '').replace(/\D/g, '');
    const phoneWithCc = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
    const text = encodeURIComponent(buildPayslipText(row));
    const url = phoneWithCc ? `https://wa.me/${phoneWithCc}?text=${text}` : `https://wa.me/?text=${text}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  // ── Excel Export ────────────────────────────────────────────────────────────
  const handleExportPayroll = () => {
    const rows = payrollSummary.map(row => ({
      'Staff Name': row.name,
      'Role': row.role,
      'Shift': row.default_shift || 'Full Day',
      'Weekly Off': row.weekly_off || 'None',
      'Mobile Number': row.mobile_number,
      'Monthly Base Salary (₹)': row.salary_per_month,
      'Daily Rate (₹)': row.daily_rate,
      'Days in Month': row.days_in_month,
      'Present Days': row.present_days,
      'Half Days': row.half_days,
      'Absent Days': row.absent_days,
      'Leave Days': row.leave_days,
      'Payable Days': row.payable_days,
      'Base Pay Earned (₹)': row.base_pay_earned,
      'Overtime Hours': row.overtime_hours,
      'Overtime Charges (₹)': row.overtime_charges,
      'Bonuses (₹)': row.bonuses_total,
      'Advances Deducted (₹)': row.advances_total,
      'Penalties / Deductions (₹)': row.deductions_total,
      'Net Payable (₹)': row.total_payable,
      'Payment Status': row.payout_status === 'paid' ? 'PAID' : 'PENDING',
      'Payment Method': row.payout?.payment_method || ''
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Staff_Payroll');
    XLSX.writeFile(wb, `Staff_Payroll_${selectedMonth}.xlsx`);
  };

  // Filtered collections
  const filteredStaffList = useMemo(() => {
    return staffList.filter(s => {
      const matchesSearch = !searchQuery.trim() ||
        s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (s.mobile_number && s.mobile_number.includes(searchQuery)) ||
        (s.role && s.role.toLowerCase().includes(searchQuery.toLowerCase()));
      const matchesRole = roleFilter === 'All' || s.role === roleFilter;
      const matchesStatus = statusFilter === 'all'
        ? true
        : statusFilter === 'active'
          ? Number(s.is_active) !== 0
          : Number(s.is_active) === 0;
      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [staffList, searchQuery, roleFilter, statusFilter]);

  const filteredAdjustments = useMemo(() => {
    if (adjustmentTypeFilter === 'all') return adjustmentRecords;
    return adjustmentRecords.filter(a => a.type === adjustmentTypeFilter);
  }, [adjustmentRecords, adjustmentTypeFilter]);

  const selectedWeekday = useMemo(() => getDayOfWeekName(selectedDate), [selectedDate]);

  return (
    <div className="p-4 sm:p-6 lg:p-8 min-h-screen bg-[#0a0a0a] text-gray-200">
      {/* ── Top Header ── */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col sm:flex-row sm:justify-between sm:items-start mb-6 gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-amber-500 to-amber-700 flex items-center justify-center shadow-[0_0_15px_rgba(245,158,11,0.3)] shrink-0">
            <CalendarDays size={20} className="text-black" strokeWidth={2.5} />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-serif font-black bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-600 bg-clip-text text-transparent tracking-tight">
              Staff Roster & Payroll
            </h1>
            <p className="text-gray-500 text-[11px] uppercase tracking-widest mt-0.5">
              Shifts, Attendance Matrix, Advances &amp; Monthly Settlement
              {maxStaffLimit !== null && (
                <span className={`ml-2 font-bold ${staffList.length >= maxStaffLimit ? 'text-red-400' : 'text-violet-300'}`}>
                  · Limit: {staffList.length}/{maxStaffLimit}
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <button
            onClick={() => openAddAdjustment('', 'advance')}
            className="flex items-center gap-1.5 bg-[#141414] hover:bg-orange-500/10 text-orange-400 border border-orange-500/30 px-3 sm:px-4 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-all cursor-pointer"
          >
            <Wallet size={14} /> Advance / Bonus
          </button>
          <button
            onClick={() => openAddOvertime()}
            className="flex items-center gap-1.5 bg-[#141414] hover:bg-amber-500/10 text-amber-400 border border-amber-500/30 px-3 sm:px-4 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-all cursor-pointer"
          >
            <Clock size={14} /> Log Overtime
          </button>
          <button
            type="button"
            disabled={maxStaffLimit !== null && staffList.length >= maxStaffLimit}
            title={maxStaffLimit !== null && staffList.length >= maxStaffLimit ? `Staff Roster limit reached (${staffList.length}/${maxStaffLimit})` : 'Add Staff'}
            onClick={openAddStaff}
            className="flex items-center gap-2 bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-black px-3.5 sm:px-4 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider transition-all shadow-[0_0_20px_rgba(245,158,11,0.25)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <UserPlus size={15} strokeWidth={2.5} /> {maxStaffLimit !== null && staffList.length >= maxStaffLimit ? `Limit (${staffList.length}/${maxStaffLimit})` : 'Add Staff'}
          </button>
        </div>
      </motion.div>

      {/* ── Tabs Navigation ── */}
      <div className="flex items-center gap-2 border-b border-white/5 pb-4 mb-6 overflow-x-auto no-scrollbar">
        {[
          { key: 'attendance', label: 'Attendance & Shifts', icon: Calendar },
          { key: 'directory', label: `Staff Directory (${staffList.length})`, icon: Users },
          { key: 'overtime', label: 'Overtime & Advances', icon: Wallet },
          { key: 'payroll', label: 'Payroll & Payslips', icon: DollarSign },
        ].map(tab => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`flex items-center gap-2 px-3.5 sm:px-4 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                isActive
                  ? 'bg-amber-500 text-black shadow-[0_0_15px_rgba(245,158,11,0.3)]'
                  : 'bg-[#121212] border border-white/5 text-gray-400 hover:text-gray-200 hover:bg-white/5'
              }`}
            >
              <Icon size={15} strokeWidth={isActive ? 2.5 : 2} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ── TAB 1: ATTENDANCE (DAILY + MONTHLY CALENDAR MATRIX) ── */}
      {activeTab === 'attendance' && (
        <div className="space-y-5">
          {/* Controls Bar */}
          <div className="bg-[#0f0f0f] border border-white/5 rounded-2xl p-3.5 sm:p-4 flex flex-col lg:flex-row lg:justify-between lg:items-center gap-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Sub-view Switcher */}
              <div className="flex items-center bg-[#181818] border border-white/10 rounded-xl p-1">
                <button
                  onClick={() => setAttendanceView('daily')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    attendanceView === 'daily' ? 'bg-amber-500 text-black' : 'text-gray-400 hover:text-gray-200'
                  }`}
                >
                  <ListFilter size={13} /> Daily Roll-Call
                </button>
                <button
                  onClick={() => setAttendanceView('monthly')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    attendanceView === 'monthly' ? 'bg-amber-500 text-black' : 'text-gray-400 hover:text-gray-200'
                  }`}
                >
                  <Grid size={13} /> Monthly Grid
                </button>
              </div>

              {attendanceView === 'daily' ? (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setSelectedDate(prev => shiftDateStr(prev, -1))}
                    className="p-2 rounded-xl bg-[#181818] border border-white/10 text-gray-400 hover:text-white cursor-pointer"
                    title="Previous Day"
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <div className="flex items-center bg-[#181818] border border-white/10 rounded-xl px-3 py-1.5 gap-2">
                    <input
                      type="date"
                      value={selectedDate}
                      onChange={e => setSelectedDate(e.target.value)}
                      className="bg-transparent text-xs sm:text-sm text-gray-200 outline-none font-bold cursor-pointer"
                    />
                  </div>
                  <button
                    onClick={() => setSelectedDate(prev => shiftDateStr(prev, 1))}
                    className="p-2 rounded-xl bg-[#181818] border border-white/10 text-gray-400 hover:text-white cursor-pointer"
                    title="Next Day"
                  >
                    <ChevronRight size={15} />
                  </button>
                  <button
                    onClick={() => setSelectedDate(new Date().toISOString().split('T')[0])}
                    className="text-xs font-bold text-amber-500 hover:underline px-2 cursor-pointer"
                  >
                    Today ({selectedWeekday.slice(0, 3)})
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <label className="text-xs text-gray-400 uppercase tracking-wider font-bold">Month:</label>
                  <input
                    type="month"
                    value={selectedMonth}
                    onChange={e => setSelectedMonth(e.target.value)}
                    className="bg-[#181818] border border-white/10 rounded-xl px-3 py-1.5 text-sm text-gray-200 outline-none font-bold cursor-pointer"
                  />
                </div>
              )}
            </div>

            {attendanceView === 'daily' && (
              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider border ${
                  attendanceSummary.unmarked > 0
                    ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                    : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                }`}>
                  {attendanceSummary.unmarked > 0
                    ? `${attendanceSummary.unmarked} Unmarked Draft`
                    : `All ${attendanceSummary.savedCount || 0} Saved`}
                </span>
                <button
                  onClick={() => markAllAs('present')}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20 transition-colors cursor-pointer"
                >
                  All Present
                </button>
                <button
                  onClick={() => markAllAs('absent')}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/20 transition-colors cursor-pointer"
                >
                  All Absent
                </button>
                <button
                  onClick={saveAttendance}
                  disabled={isSavingAttendance}
                  className="flex items-center gap-1.5 bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-black font-black px-4 py-2 rounded-xl text-xs uppercase tracking-wider shadow-[0_0_15px_rgba(245,158,11,0.2)] transition-all cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 size={14} />
                  {isSavingAttendance ? 'Saving...' : 'Save Attendance'}
                </button>
              </div>
            )}
          </div>

          {attendanceView === 'daily' ? (
            <>
              {/* Quick Stats Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {[
                  { label: 'Total Active Staff', val: attendanceSummary.total || 0, color: 'text-gray-100', bg: 'bg-white/5 border-white/5' },
                  { label: 'Present', val: attendanceSummary.present || 0, color: 'text-emerald-400', bg: 'bg-emerald-500/10 border-emerald-500/20' },
                  { label: 'Half Day', val: attendanceSummary.half_day || 0, color: 'text-amber-400', bg: 'bg-amber-500/10 border-amber-500/20' },
                  { label: 'Absent', val: attendanceSummary.absent || 0, color: 'text-red-400', bg: 'bg-red-500/10 border-red-500/20' },
                  { label: 'On Leave', val: attendanceSummary.leave || 0, color: 'text-blue-400', bg: 'bg-blue-500/10 border-blue-500/20' },
                ].map(s => (
                  <div key={s.label} className={`${s.bg} border rounded-2xl p-3 text-center`}>
                    <p className={`text-xl sm:text-2xl font-black font-mono ${s.color}`}>{s.val}</p>
                    <p className="text-[10px] text-gray-500 uppercase tracking-widest mt-0.5">{s.label}</p>
                  </div>
                ))}
              </div>

              {/* Daily Roll-Call Table */}
              <div className="bg-[#0f0f0f] border border-white/5 rounded-2xl overflow-hidden shadow-2xl">
                <div className="overflow-x-auto">
                  <table className="w-full text-left min-w-[820px]">
                    <thead>
                      <tr className="border-b border-white/5 bg-[#141414] text-[11px] text-gray-500 uppercase tracking-widest font-bold">
                        <th className="px-4 py-3.5">Staff Member</th>
                        <th className="px-4 py-3.5">Shift</th>
                        <th className="px-4 py-3.5">Status</th>
                        <th className="px-4 py-3.5">Check-In / Out</th>
                        <th className="px-4 py-3.5">Notes</th>
                        <th className="px-4 py-3.5 text-right">Quick Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 text-xs">
                      {attendanceRecords.length === 0 ? (
                        <tr>
                          <td colSpan="6" className="px-5 py-12 text-center text-gray-600">
                            No active staff members found. Add staff members first!
                          </td>
                        </tr>
                      ) : (
                        attendanceRecords.map(rec => {
                          const curStatus = rec.status === 'unmarked' ? 'present' : rec.status;
                          const isWeeklyOff = rec.weekly_off && rec.weekly_off === selectedWeekday;
                          return (
                            <tr key={rec.staff_id} className="hover:bg-white/[0.02] transition-colors">
                              <td className="px-4 py-3.5">
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-gray-100 text-sm">{rec.name}</span>
                                  {!rec.is_saved && (
                                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/25 font-bold uppercase">
                                      Draft
                                    </span>
                                  )}
                                  {isWeeklyOff && (
                                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-400 border border-blue-500/25 font-bold uppercase">
                                      Weekly Off
                                    </span>
                                  )}
                                </div>
                                <span className="text-[10px] text-gray-500 block mt-0.5">
                                  {rec.role || 'Staff'} · ₹{rec.salary_per_month}/mo
                                </span>
                              </td>
                              <td className="px-4 py-3.5">
                                <select
                                  value={rec.shift_label || rec.default_shift || 'Full Day'}
                                  onChange={e => handleAttendanceFieldChange(rec.staff_id, 'shift_label', e.target.value)}
                                  className="bg-[#161616] border border-white/10 rounded-lg px-2 py-1.5 text-[11px] text-gray-200 outline-none focus:border-amber-500/50"
                                >
                                  {SHIFTS.map(sh => <option key={sh} value={sh}>{sh}</option>)}
                                </select>
                              </td>
                              <td className="px-4 py-3.5">
                                <div className="flex items-center gap-1 flex-wrap">
                                  {ATTENDANCE_STATUSES.map(st => {
                                    const isSelected = curStatus === st.key;
                                    return (
                                      <button
                                        key={st.key}
                                        type="button"
                                        onClick={() => handleStatusChange(rec.staff_id, st.key)}
                                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-all cursor-pointer border ${
                                          isSelected
                                            ? `${st.color} shadow-sm font-black`
                                            : 'bg-white/5 border-white/5 text-gray-500 hover:text-gray-300'
                                        }`}
                                      >
                                        {st.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </td>
                              <td className="px-4 py-3.5">
                                <div className="flex items-center gap-1">
                                  <input
                                    type="text"
                                    placeholder="09:00 AM"
                                    value={rec.check_in || ''}
                                    onChange={e => handleAttendanceFieldChange(rec.staff_id, 'check_in', e.target.value)}
                                    className="w-20 bg-[#161616] border border-white/10 rounded-lg px-2 py-1 text-[11px] text-gray-300 outline-none focus:border-amber-500/50"
                                  />
                                  <span className="text-gray-600">-</span>
                                  <input
                                    type="text"
                                    placeholder="09:00 PM"
                                    value={rec.check_out || ''}
                                    onChange={e => handleAttendanceFieldChange(rec.staff_id, 'check_out', e.target.value)}
                                    className="w-20 bg-[#161616] border border-white/10 rounded-lg px-2 py-1 text-[11px] text-gray-300 outline-none focus:border-amber-500/50"
                                  />
                                </div>
                              </td>
                              <td className="px-4 py-3.5">
                                <input
                                  type="text"
                                  placeholder="Remarks..."
                                  value={rec.notes || ''}
                                  onChange={e => handleAttendanceFieldChange(rec.staff_id, 'notes', e.target.value)}
                                  className="w-32 bg-[#161616] border border-white/10 rounded-lg px-2 py-1 text-[11px] text-gray-300 outline-none focus:border-amber-500/50"
                                />
                              </td>
                              <td className="px-4 py-3.5 text-right whitespace-nowrap">
                                <button
                                  onClick={() => openAddOvertime(rec.staff_id)}
                                  className="px-2.5 py-1 text-[11px] font-bold text-amber-500 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/20 rounded-lg transition-colors cursor-pointer"
                                >
                                  + OT
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            /* Monthly Calendar Heatmap Grid */
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-gray-400 px-1">
                <span className="flex items-center gap-1.5"><span className="w-5 h-5 rounded inline-flex items-center justify-center bg-emerald-500/20 text-emerald-400 font-bold">P</span> Present</span>
                <span className="flex items-center gap-1.5"><span className="w-5 h-5 rounded inline-flex items-center justify-center bg-amber-500/20 text-amber-400 font-bold">H</span> Half Day</span>
                <span className="flex items-center gap-1.5"><span className="w-5 h-5 rounded inline-flex items-center justify-center bg-red-500/20 text-red-400 font-bold">A</span> Absent</span>
                <span className="flex items-center gap-1.5"><span className="w-5 h-5 rounded inline-flex items-center justify-center bg-blue-500/20 text-blue-400 font-bold">L</span> Leave</span>
                <span className="text-gray-500 ml-auto">Click any day number to edit roll-call</span>
              </div>

              <div className="bg-[#0f0f0f] border border-white/5 rounded-2xl overflow-hidden shadow-2xl">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-white/5 bg-[#141414] text-[10px] text-gray-500 font-bold">
                        <th className="px-4 py-3 sticky left-0 bg-[#141414] z-10 min-w-[150px] uppercase tracking-wider">Staff</th>
                        {Array.from({ length: monthlyGrid.daysInMonth }, (_, idx) => {
                          const dd = String(idx + 1).padStart(2, '0');
                          return (
                            <th key={dd} className="px-1 py-2.5 text-center min-w-[28px]">
                              <button
                                onClick={() => { setSelectedDate(`${selectedMonth}-${dd}`); setAttendanceView('daily'); }}
                                className="hover:text-amber-400 cursor-pointer font-mono"
                                title={`Edit ${selectedMonth}-${dd}`}
                              >
                                {idx + 1}
                              </button>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 text-[11px]">
                      {monthlyGrid.data.length === 0 ? (
                        <tr>
                          <td colSpan={monthlyGrid.daysInMonth + 1} className="px-5 py-10 text-center text-gray-600">
                            No staff records found for {selectedMonth}.
                          </td>
                        </tr>
                      ) : (
                        monthlyGrid.data.map(row => (
                          <tr key={row.staff_id} className="hover:bg-white/[0.02]">
                            <td className="px-4 py-2.5 sticky left-0 bg-[#0f0f0f] border-r border-white/5 z-10">
                              <span className="font-bold text-gray-200 block truncate max-w-[140px]">{row.name}</span>
                              <span className="text-[9px] text-gray-500">{row.role} · {row.default_shift || 'Full'}</span>
                            </td>
                            {Array.from({ length: monthlyGrid.daysInMonth }, (_, idx) => {
                              const dd = String(idx + 1).padStart(2, '0');
                              const cell = row.days?.[dd];
                              const st = ATTENDANCE_STATUSES.find(s => s.key === cell?.status);
                              return (
                                <td key={dd} className="px-0.5 py-2 text-center">
                                  {st ? (
                                    <button
                                      onClick={() => { setSelectedDate(`${selectedMonth}-${dd}`); setAttendanceView('daily'); }}
                                      title={`${row.name} · ${selectedMonth}-${dd}: ${st.label}${cell.shift ? ` (${cell.shift})` : ''}`}
                                      className={`w-6 h-6 rounded text-[10px] font-black inline-flex items-center justify-center border cursor-pointer ${st.color}`}
                                    >
                                      {st.short}
                                    </button>
                                  ) : (
                                    <button
                                      onClick={() => { setSelectedDate(`${selectedMonth}-${dd}`); setAttendanceView('daily'); }}
                                      className="w-6 h-6 rounded text-[10px] text-gray-700 hover:bg-white/5 inline-flex items-center justify-center cursor-pointer"
                                      title={`Mark ${selectedMonth}-${dd}`}
                                    >
                                      ·
                                    </button>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── TAB 2: STAFF DIRECTORY ── */}
      {activeTab === 'directory' && (
        <div className="space-y-6">
          {/* Search & Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
            <div className="flex items-center gap-2 flex-1 sm:max-w-md bg-[#0f0f0f] border border-white/10 rounded-xl px-3 py-2">
              <Search size={16} className="text-gray-500 shrink-0" />
              <input
                type="text"
                placeholder="Search staff by name, phone or role..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="bg-transparent text-sm text-gray-200 outline-none w-full"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                className="bg-[#0f0f0f] border border-white/10 text-gray-300 text-xs rounded-xl px-3 py-2 outline-none focus:border-amber-500/50"
              >
                <option value="active">Active Only</option>
                <option value="all">All Staff</option>
                <option value="inactive">Inactive / Left</option>
              </select>
              <select
                value={roleFilter}
                onChange={e => setRoleFilter(e.target.value)}
                className="bg-[#0f0f0f] border border-white/10 text-gray-300 text-xs rounded-xl px-3 py-2 outline-none focus:border-amber-500/50"
              >
                <option value="All">All Roles</option>
                {rolesList.map(r => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
          </div>

          {loading ? (
            <div className="py-12 text-center text-gray-500 text-sm">Loading staff directory...</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredStaffList.map(staff => (
                <motion.div
                  key={staff.id}
                  layout
                  className={`bg-[#0f0f0f] border rounded-2xl p-5 flex flex-col justify-between shadow-lg transition-all ${
                    Number(staff.is_active) === 0 ? 'border-red-500/15 opacity-75' : 'border-white/5 hover:border-amber-500/20'
                  }`}
                >
                  <div>
                    <div className="flex justify-between items-start gap-2 mb-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="font-bold text-lg text-gray-100 truncate">{staff.name}</h3>
                          {Number(staff.is_active) === 0 && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 border border-red-500/25 font-bold uppercase">Inactive</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/10 border border-purple-500/20 text-purple-400 uppercase tracking-wider">
                            {staff.role || 'Staff'}
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 border border-amber-500/20 text-amber-400">
                            <Sun size={10} /> {staff.default_shift || 'Full Day'}
                          </span>
                          {staff.weekly_off && staff.weekly_off !== 'None' && (
                            <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/10 border border-blue-500/20 text-blue-400">
                              Off: {staff.weekly_off.slice(0, 3)}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="font-mono font-black text-amber-500 text-base shrink-0">
                        ₹{staff.salary_per_month}/mo
                      </span>
                    </div>

                    <div className="space-y-1.5 text-xs text-gray-400 mt-3 border-t border-white/5 pt-3">
                      <p className="flex items-center gap-2">
                        <Phone size={13} className="text-gray-500 shrink-0" />
                        <span>{staff.mobile_number}</span>
                        {staff.alt_number && <span className="text-gray-600">/ {staff.alt_number}</span>}
                      </p>
                      {staff.shift_timing && (
                        <p className="flex items-center gap-2 text-gray-400 text-[11px]">
                          <Clock size={12} className="text-gray-500 shrink-0" />
                          <span>Shift Hours: {staff.shift_timing}</span>
                        </p>
                      )}
                      {staff.address && (
                        <p className="flex items-start gap-2">
                          <MapPin size={13} className="text-gray-500 shrink-0 mt-0.5" />
                          <span className="truncate">{staff.address}</span>
                        </p>
                      )}
                      {staff.joined_date && (
                        <p className="flex items-center gap-2 text-gray-500 text-[11px]">
                          <Briefcase size={12} className="shrink-0" />
                          <span>Joined: {staff.joined_date}</span>
                        </p>
                      )}
                    </div>

                    {/* Mini stats */}
                    <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-white/5 text-center text-xs">
                      <div className="bg-white/5 rounded-xl p-2">
                        <span className="block text-emerald-400 font-bold font-mono text-sm">{staff.month_present || 0}</span>
                        <span className="text-[9px] text-gray-500 uppercase">This Month</span>
                      </div>
                      <div className="bg-white/5 rounded-xl p-2">
                        <span className="block text-amber-400 font-bold font-mono text-sm">{staff.total_overtime_hours || 0}h</span>
                        <span className="text-[9px] text-gray-500 uppercase">OT Hours</span>
                      </div>
                      <div className="bg-white/5 rounded-xl p-2">
                        <span className="block text-orange-400 font-bold font-mono text-sm">₹{staff.month_advances || 0}</span>
                        <span className="text-[9px] text-gray-500 uppercase">Advances</span>
                      </div>
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="flex flex-wrap gap-2 mt-4 pt-3 border-t border-white/5">
                    <button
                      onClick={() => openAddOvertime(staff.id)}
                      className="flex-1 py-2 px-2 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/20 rounded-xl text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer text-center"
                    >
                      + OT
                    </button>
                    <button
                      onClick={() => openAddAdjustment(staff.id, 'advance')}
                      className="flex-1 py-2 px-2 bg-orange-500/10 hover:bg-orange-500/20 text-orange-400 border border-orange-500/20 rounded-xl text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer text-center"
                    >
                      + Advance
                    </button>
                    <button
                      onClick={() => openEditStaff(staff)}
                      className="p-2 bg-white/5 hover:bg-white/10 text-gray-400 hover:text-gray-200 border border-white/10 rounded-xl transition-colors cursor-pointer"
                      title="Edit Staff"
                    >
                      <Edit2 size={14} />
                    </button>
                    <button
                      onClick={() => handleDeleteStaff(staff)}
                      className="p-2 bg-red-500/5 hover:bg-red-500/10 text-red-400/70 hover:text-red-400 border border-red-500/10 rounded-xl transition-colors cursor-pointer"
                      title="Delete Staff"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </motion.div>
              ))}

              {filteredStaffList.length === 0 && (
                <div className="col-span-full py-16 text-center text-gray-600 bg-[#0f0f0f] border border-white/5 rounded-2xl">
                  <Users size={36} className="mx-auto mb-3 opacity-30" />
                  <p className="text-sm">No staff members match the filter.</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── TAB 3: OVERTIME & ADVANCES / BONUSES / DEDUCTIONS ── */}
      {activeTab === 'overtime' && (
        <div className="space-y-6">
          {/* Month Bar */}
          <div className="bg-[#0f0f0f] border border-white/5 rounded-2xl p-4 flex flex-wrap justify-between items-center gap-4">
            <div className="flex items-center gap-3">
              <label className="text-xs text-gray-400 uppercase tracking-wider font-bold">Month:</label>
              <input
                type="month"
                value={selectedMonth}
                onChange={e => setSelectedMonth(e.target.value)}
                className="bg-[#181818] border border-white/10 rounded-xl px-3 py-1.5 text-sm text-gray-200 outline-none font-bold cursor-pointer"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                onClick={() => openAddAdjustment('', 'advance')}
                className="flex items-center gap-1.5 bg-orange-500/15 hover:bg-orange-500/25 text-orange-400 border border-orange-500/30 font-bold px-3.5 py-2 rounded-xl text-xs uppercase tracking-wider cursor-pointer"
              >
                <Wallet size={14} /> Log Advance / Bonus
              </button>
              <button
                onClick={() => openAddOvertime()}
                className="flex items-center gap-1.5 bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black px-3.5 py-2 rounded-xl text-xs uppercase tracking-wider cursor-pointer"
              >
                <Plus size={14} strokeWidth={2.5} /> Log Overtime
              </button>
            </div>
          </div>

          {/* Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Overtime Total', val: `₹${(overtimeSummary.totalCharges || 0).toLocaleString()}`, sub: `${overtimeSummary.totalHours || 0} hrs logged`, color: 'text-amber-400' },
              { label: 'Salary Advances', val: `₹${(adjustmentSummary.totalAdvances || 0).toLocaleString()}`, sub: 'Deducted at settlement', color: 'text-orange-400' },
              { label: 'Bonuses / Incentives', val: `₹${(adjustmentSummary.totalBonuses || 0).toLocaleString()}`, sub: 'Added to payout', color: 'text-emerald-400' },
              { label: 'Deductions / Fines', val: `₹${(adjustmentSummary.totalDeductions || 0).toLocaleString()}`, sub: 'Subtracted from payout', color: 'text-red-400' },
            ].map(card => (
              <div key={card.label} className="bg-[#0f0f0f] border border-white/5 rounded-2xl p-4 shadow-lg">
                <p className={`text-xl sm:text-2xl font-black font-mono ${card.color}`}>{card.val}</p>
                <p className="text-[11px] font-bold text-gray-300 uppercase tracking-wider mt-1">{card.label}</p>
                <p className="text-[10px] text-gray-500 mt-0.5">{card.sub}</p>
              </div>
            ))}
          </div>

          {/* Adjustments Ledger */}
          <div className="bg-[#0f0f0f] border border-white/5 rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-white/5 flex flex-wrap justify-between items-center gap-3 bg-[#121212]">
              <h3 className="font-bold text-sm text-gray-100 uppercase tracking-wider flex items-center gap-2">
                <Wallet size={15} className="text-orange-400" /> Advances, Bonuses & Deductions
              </h3>
              <div className="flex items-center gap-1.5">
                {['all', 'advance', 'bonus', 'deduction'].map(t => (
                  <button
                    key={t}
                    onClick={() => setAdjustmentTypeFilter(t)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase cursor-pointer transition-colors ${
                      adjustmentTypeFilter === t ? 'bg-amber-500 text-black' : 'bg-white/5 text-gray-400 hover:text-gray-200'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left min-w-[680px]">
                <thead>
                  <tr className="border-b border-white/5 bg-[#141414] text-[11px] text-gray-500 uppercase tracking-widest font-bold">
                    <th className="px-5 py-3.5">Date</th>
                    <th className="px-5 py-3.5">Staff Member</th>
                    <th className="px-5 py-3.5">Type</th>
                    <th className="px-5 py-3.5">Amount</th>
                    <th className="px-5 py-3.5">Reason</th>
                    <th className="px-5 py-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-xs">
                  {filteredAdjustments.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="px-5 py-10 text-center text-gray-600">
                        No salary adjustments recorded for {selectedMonth}.
                      </td>
                    </tr>
                  ) : (
                    filteredAdjustments.map(adj => {
                      const meta = ADJUSTMENT_TYPES.find(a => a.key === adj.type) || ADJUSTMENT_TYPES[0];
                      return (
                        <tr key={adj.id} className="hover:bg-white/[0.02]">
                          <td className="px-5 py-3.5 font-mono text-gray-300">{adj.date}</td>
                          <td className="px-5 py-3.5">
                            <span className="font-bold text-gray-100">{adj.staff_name}</span>
                            <span className="text-[10px] text-gray-500 block">{adj.staff_role}</span>
                          </td>
                          <td className="px-5 py-3.5">
                            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${meta.badge}`}>
                              {adj.type}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 font-mono font-black text-sm text-gray-100">
                            {meta.sign}₹{adj.amount}
                          </td>
                          <td className="px-5 py-3.5 text-gray-400">
                            {adj.reason}
                            {adj.recorded_by && <span className="text-[10px] text-gray-600 block">by {adj.recorded_by}</span>}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <button
                              onClick={() => handleDeleteAdjustment(adj)}
                              className="p-1.5 text-red-400/60 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer"
                              title="Delete Adjustment"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Overtime Table */}
          <div className="bg-[#0f0f0f] border border-white/5 rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-white/5 bg-[#121212] flex justify-between items-center">
              <h3 className="font-bold text-sm text-gray-100 uppercase tracking-wider flex items-center gap-2">
                <Clock size={15} className="text-amber-400" /> Overtime Log ({overtimeRecords.length})
              </h3>
              <span className="text-xs font-mono font-bold text-amber-400">
                {overtimeSummary.totalHours || 0} hrs · ₹{overtimeSummary.totalCharges || 0}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left min-w-[680px]">
                <thead>
                  <tr className="border-b border-white/5 bg-[#141414] text-[11px] text-gray-500 uppercase tracking-widest font-bold">
                    <th className="px-5 py-3.5">Date</th>
                    <th className="px-5 py-3.5">Staff Member</th>
                    <th className="px-5 py-3.5">Role</th>
                    <th className="px-5 py-3.5">Overtime Hours</th>
                    <th className="px-5 py-3.5">Rate / Charges</th>
                    <th className="px-5 py-3.5">Reason / Notes</th>
                    <th className="px-5 py-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-xs">
                  {overtimeRecords.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="px-5 py-10 text-center text-gray-600">
                        No overtime records logged for {selectedMonth}.
                      </td>
                    </tr>
                  ) : (
                    overtimeRecords.map(rec => (
                      <tr key={rec.id} className="hover:bg-white/[0.02] transition-colors">
                        <td className="px-5 py-3.5 font-mono text-gray-300 font-bold">{rec.date}</td>
                        <td className="px-5 py-3.5 font-bold text-gray-100">{rec.staff_name}</td>
                        <td className="px-5 py-3.5 text-gray-400">{rec.staff_role}</td>
                        <td className="px-5 py-3.5">
                          <span className="font-mono font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-lg border border-amber-500/20">
                            {rec.hours} hrs
                          </span>
                        </td>
                        <td className="px-5 py-3.5 font-mono font-black text-amber-500 text-sm">
                          ₹{rec.total_charges}
                          {rec.hourly_rate > 0 && (
                            <span className="text-[10px] text-gray-500 ml-1.5 font-normal">(@ ₹{rec.hourly_rate}/hr)</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-gray-400 italic">{rec.reason || '—'}</td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            onClick={() => handleDeleteOvertime(rec)}
                            className="p-1.5 text-red-400/60 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer"
                            title="Delete Record"
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── TAB 4: MONTHLY PAYROLL, SETTLEMENT & PAYSLIPS ── */}
      {activeTab === 'payroll' && (
        <div className="space-y-6">
          {/* Header Controls */}
          <div className="bg-[#0f0f0f] border border-white/5 rounded-2xl p-4 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label className="text-xs text-gray-400 uppercase tracking-wider font-bold">Month:</label>
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={e => setSelectedMonth(e.target.value)}
                  className="bg-[#181818] border border-white/10 rounded-xl px-3 py-1.5 text-sm text-gray-200 outline-none font-bold cursor-pointer"
                />
              </div>

              <label className="flex items-center gap-2 bg-[#161616] border border-white/10 rounded-xl px-3 py-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={paidLeaveIncluded}
                  onChange={e => setPaidLeaveIncluded(e.target.checked)}
                  className="accent-amber-500 w-3.5 h-3.5 cursor-pointer"
                />
                <span className="text-xs font-bold text-gray-300">Paid Leave Included</span>
              </label>
            </div>

            <button
              onClick={handleExportPayroll}
              className="flex items-center justify-center gap-2 bg-green-500/10 text-green-400 border border-green-500/20 hover:bg-green-500/20 px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer"
            >
              <Download size={14} /> Export Payroll Excel
            </button>
          </div>

          {/* Grand Totals Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Staff Settled', val: `${payrollTotals.paidCount || 0} / ${payrollTotals.totalStaff || 0}`, color: 'text-gray-100' },
              { label: 'Base Earned', val: `₹${(payrollTotals.totalBaseEarned || 0).toLocaleString()}`, color: 'text-gray-300' },
              { label: 'Overtime', val: `+₹${(payrollTotals.totalOvertimeCharges || 0).toLocaleString()}`, color: 'text-amber-400' },
              { label: 'Bonuses', val: `+₹${(payrollTotals.totalBonuses || 0).toLocaleString()}`, color: 'text-emerald-400' },
              { label: 'Advances & Fines', val: `-₹${((payrollTotals.totalAdvances || 0) + (payrollTotals.totalDeductions || 0)).toLocaleString()}`, color: 'text-orange-400' },
              { label: 'Net Payable', val: `₹${(payrollTotals.totalPayable || 0).toLocaleString()}`, color: 'text-emerald-400' },
            ].map(item => (
              <div key={item.label} className="bg-[#0f0f0f] border border-white/5 rounded-2xl p-3.5 text-center shadow-lg">
                <p className={`text-lg sm:text-xl font-black font-mono ${item.color}`}>{item.val}</p>
                <p className="text-[10px] text-gray-500 uppercase tracking-widest mt-0.5 font-bold">{item.label}</p>
              </div>
            ))}
          </div>

          {/* Payroll Table */}
          <div className="bg-[#0f0f0f] border border-white/5 rounded-2xl overflow-hidden shadow-2xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left min-w-[960px]">
                <thead>
                  <tr className="border-b border-white/5 bg-[#141414] text-[11px] text-gray-500 uppercase tracking-widest font-bold">
                    <th className="px-4 py-4">Staff Member</th>
                    <th className="px-4 py-4">Salary / Rate</th>
                    <th className="px-4 py-4">Attendance</th>
                    <th className="px-4 py-4">Base Earned</th>
                    <th className="px-4 py-4">OT & Bonus</th>
                    <th className="px-4 py-4">Adv / Deduct</th>
                    <th className="px-4 py-4 text-right">Net Payable</th>
                    <th className="px-4 py-4 text-right">Settlement & Slip</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-xs">
                  {payrollSummary.length === 0 ? (
                    <tr>
                      <td colSpan="8" className="px-5 py-12 text-center text-gray-600">
                        No staff members found for {selectedMonth}.
                      </td>
                    </tr>
                  ) : (
                    payrollSummary.map(row => {
                      const isPaid = row.payout_status === 'paid';
                      return (
                        <tr key={row.staff_id} className="hover:bg-white/[0.02] transition-colors">
                          <td className="px-4 py-4">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-gray-100 text-sm">{row.name}</span>
                              {!row.is_active && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-red-500/10 text-red-400 border border-red-500/20">Inactive</span>
                              )}
                            </div>
                            <span className="text-[10px] text-gray-500 block">{row.role} · {row.default_shift || 'Full Day'}</span>
                          </td>
                          <td className="px-4 py-4 font-mono">
                            <span className="font-bold text-gray-200 block">₹{row.salary_per_month}</span>
                            <span className="text-[10px] text-gray-500">₹{row.daily_rate}/day ({row.days_in_month}d)</span>
                          </td>
                          <td className="px-4 py-4">
                            <div>
                              <span className="text-emerald-400 font-bold font-mono">{row.present_days}P</span>
                              <span className="text-gray-600 mx-1">/</span>
                              <span className="text-amber-400 font-bold font-mono">{row.half_days}H</span>
                              <span className="text-gray-600 mx-1">/</span>
                              <span className="text-red-400 font-bold font-mono">{row.absent_days}A</span>
                              <span className="text-gray-600 mx-1">/</span>
                              <span className="text-blue-400 font-bold font-mono">{row.leave_days}L</span>
                            </div>
                            <span className="text-[10px] text-gray-500 font-mono">{row.payable_days} payable days</span>
                          </td>
                          <td className="px-4 py-4 font-mono font-bold text-gray-200">
                            ₹{row.base_pay_earned}
                          </td>
                          <td className="px-4 py-4 font-mono">
                            {row.overtime_charges > 0 && (
                              <span className="text-amber-400 font-bold block">+₹{row.overtime_charges} OT ({row.overtime_hours}h)</span>
                            )}
                            {row.bonuses_total > 0 && (
                              <span className="text-emerald-400 font-bold block">+₹{row.bonuses_total} Bonus</span>
                            )}
                            {row.overtime_charges === 0 && row.bonuses_total === 0 && (
                              <span className="text-gray-600">—</span>
                            )}
                          </td>
                          <td className="px-4 py-4 font-mono">
                            {row.advances_total > 0 && (
                              <span className="text-orange-400 font-bold block">-₹{row.advances_total} Adv</span>
                            )}
                            {row.deductions_total > 0 && (
                              <span className="text-red-400 font-bold block">-₹{row.deductions_total} Fine</span>
                            )}
                            {row.advances_total === 0 && row.deductions_total === 0 && (
                              <span className="text-gray-600">—</span>
                            )}
                          </td>
                          <td className="px-4 py-4 text-right">
                            <span className="font-mono font-black text-amber-500 text-base block">
                              ₹{row.total_payable.toLocaleString()}
                            </span>
                            {isPaid && row.payout && (
                              <span className="text-[10px] text-emerald-400 font-bold">
                                Paid ({row.payout.payment_method})
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => setSlipModalRow(row)}
                                className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10 cursor-pointer"
                                title="View / Print / WhatsApp Payslip"
                              >
                                <Printer size={13} />
                              </button>
                              {isPaid ? (
                                <button
                                  onClick={() => handleVoidPayout(row)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-red-500/15 text-emerald-400 hover:text-red-400 border border-emerald-500/30 hover:border-red-500/30 text-[11px] font-bold transition-colors cursor-pointer"
                                  title="Click to void payout"
                                >
                                  <RotateCcw size={11} /> Paid ✓
                                </button>
                              ) : (
                                <button
                                  onClick={() => openPayModal(row)}
                                  className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-black font-black text-[11px] uppercase tracking-wider cursor-pointer"
                                >
                                  Pay
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL 1: ADD / EDIT STAFF ── */}
      <AnimatePresence>
        {showStaffModal && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4"
            onClick={() => setShowStaffModal(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 10 }}
              className="bg-[#0f0f0f] border border-amber-500/20 rounded-2xl sm:rounded-3xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex justify-between items-center border-b border-white/5 pb-3">
                <h3 className="font-serif font-black text-lg text-gray-100">
                  {editingStaff ? 'Edit Staff Member' : 'Add New Staff Member'}
                </h3>
                <button onClick={() => setShowStaffModal(false)} className="text-gray-500 hover:text-gray-300 cursor-pointer">
                  <XCircle size={18} />
                </button>
              </div>

              <form onSubmit={handleStaffFormSubmit} className="space-y-3.5">
                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                    Full Name <span className="text-amber-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Ramesh Kumar"
                    value={staffFormData.name}
                    onChange={e => setStaffFormData({ ...staffFormData, name: e.target.value })}
                    className="w-full bg-[#181818] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      Role / Designation
                    </label>
                    <select
                      value={isOtherRole ? 'Other' : staffFormData.role}
                      onChange={e => {
                        const val = e.target.value;
                        if (val === 'Other') {
                          setIsOtherRole(true);
                          setStaffFormData({ ...staffFormData, role: 'Other' });
                        } else {
                          setIsOtherRole(false);
                          setStaffFormData({ ...staffFormData, role: val });
                        }
                      }}
                      className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                    >
                      {rolesList.map(r => <option key={r} value={r}>{r}</option>)}
                    </select>

                    {(isOtherRole || staffFormData.role === 'Other') && (
                      <div className="mt-2 space-y-1 bg-amber-500/5 border border-amber-500/20 rounded-xl p-2.5">
                        <label className="text-[10px] font-black uppercase tracking-wider text-amber-400 block">
                          Specify Designation
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            placeholder="e.g. Pastry Chef..."
                            value={customRoleInput}
                            onChange={e => setCustomRoleInput(e.target.value)}
                            className="flex-1 bg-[#121212] border border-amber-500/40 rounded-lg px-2.5 py-1.5 text-xs text-gray-100 outline-none focus:border-amber-500"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const trimmed = customRoleInput.trim();
                              if (trimmed) {
                                setRolesList(prev => [trimmed, ...prev.filter(r => r !== trimmed && r !== 'Other'), 'Other']);
                                setStaffFormData({ ...staffFormData, role: trimmed });
                                setIsOtherRole(false);
                                setCustomRoleInput('');
                              }
                            }}
                            disabled={!customRoleInput.trim()}
                            className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-black font-black text-xs rounded-lg transition-colors disabled:opacity-40 cursor-pointer"
                          >
                            Set
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      Monthly Salary (₹) <span className="text-amber-500">*</span>
                    </label>
                    <input
                      type="number"
                      required
                      placeholder="e.g. 18000"
                      value={staffFormData.salary_per_month}
                      onChange={e => setStaffFormData({ ...staffFormData, salary_per_month: e.target.value })}
                      className="w-full bg-[#181818] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50 font-mono"
                    />
                  </div>
                </div>

                {/* Shift & Weekly Off Row */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      Default Shift
                    </label>
                    <select
                      value={staffFormData.default_shift}
                      onChange={e => setStaffFormData({ ...staffFormData, default_shift: e.target.value })}
                      className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                    >
                      {SHIFTS.map(sh => <option key={sh} value={sh}>{sh}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      Shift Timings
                    </label>
                    <input
                      type="text"
                      placeholder="10 AM - 10 PM"
                      value={staffFormData.shift_timing}
                      onChange={e => setStaffFormData({ ...staffFormData, shift_timing: e.target.value })}
                      className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      Weekly Off
                    </label>
                    <select
                      value={staffFormData.weekly_off}
                      onChange={e => setStaffFormData({ ...staffFormData, weekly_off: e.target.value })}
                      className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                    >
                      {WEEKDAYS.map(wd => <option key={wd} value={wd}>{wd}</option>)}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      Mobile Number <span className="text-amber-500">*</span>
                    </label>
                    <input
                      type="tel"
                      required
                      placeholder="e.g. 9876543210"
                      value={staffFormData.mobile_number}
                      onChange={e => setStaffFormData({ ...staffFormData, mobile_number: e.target.value })}
                      className="w-full bg-[#181818] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      Alternate Mobile
                    </label>
                    <input
                      type="tel"
                      placeholder="e.g. 9123456780"
                      value={staffFormData.alt_number}
                      onChange={e => setStaffFormData({ ...staffFormData, alt_number: e.target.value })}
                      className="w-full bg-[#181818] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                    Residential Address
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Enter complete residential address..."
                    value={staffFormData.address}
                    onChange={e => setStaffFormData({ ...staffFormData, address: e.target.value })}
                    className="w-full bg-[#181818] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      Date Joined
                    </label>
                    <input
                      type="date"
                      value={staffFormData.joined_date}
                      onChange={e => setStaffFormData({ ...staffFormData, joined_date: e.target.value })}
                      className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                    />
                  </div>

                  {editingStaff && (
                    <div>
                      <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                        Employment Status
                      </label>
                      <select
                        value={Number(staffFormData.is_active)}
                        onChange={e => setStaffFormData({ ...staffFormData, is_active: Number(e.target.value) })}
                        className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                      >
                        <option value={1}>Active</option>
                        <option value={0}>Inactive / Former</option>
                      </select>
                    </div>
                  )}
                </div>

                {staffFormError && (
                  <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-xl p-2.5 flex items-center gap-1.5">
                    <AlertCircle size={14} className="shrink-0" /> {staffFormError}
                  </p>
                )}

                <div className="flex gap-3 pt-3 border-t border-white/5">
                  <button
                    type="button"
                    onClick={() => setShowStaffModal(false)}
                    className="flex-1 py-2.5 rounded-xl border border-white/10 text-gray-400 hover:text-gray-200 font-bold text-xs uppercase tracking-wider cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingStaff}
                    className="flex-1 py-2.5 bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black text-xs uppercase tracking-wider rounded-xl cursor-pointer disabled:opacity-50"
                  >
                    {isSubmittingStaff ? 'Saving...' : editingStaff ? 'Save Changes' : 'Add Staff'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── MODAL 2: LOG OVERTIME ── */}
      <AnimatePresence>
        {showOvertimeModal && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4"
            onClick={() => setShowOvertimeModal(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 10 }}
              className="bg-[#0f0f0f] border border-amber-500/20 rounded-2xl sm:rounded-3xl max-w-md w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex justify-between items-center border-b border-white/5 pb-3">
                <h3 className="font-serif font-black text-lg text-gray-100">
                  Log Overtime Hours & Charges
                </h3>
                <button onClick={() => setShowOvertimeModal(false)} className="text-gray-500 hover:text-gray-300 cursor-pointer">
                  <XCircle size={18} />
                </button>
              </div>

              <form onSubmit={handleOtFormSubmit} className="space-y-3.5">
                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                    Select Staff Member <span className="text-amber-500">*</span>
                  </label>
                  <select
                    value={otFormData.staff_id}
                    onChange={e => setOtFormData({ ...otFormData, staff_id: e.target.value })}
                    className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                  >
                    <option value="">-- Choose Staff --</option>
                    {staffList.map(s => (
                      <option key={s.id} value={s.id}>{s.name} ({s.role || 'Staff'})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                    Overtime Date
                  </label>
                  <input
                    type="date"
                    value={otFormData.date}
                    onChange={e => setOtFormData({ ...otFormData, date: e.target.value })}
                    className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-200 outline-none font-bold"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      Hours Worked <span className="text-amber-500">*</span>
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0.5"
                      required
                      value={otFormData.hours}
                      onChange={e => setOtFormData({ ...otFormData, hours: e.target.value })}
                      className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-200 outline-none font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      Hourly Rate (₹)
                    </label>
                    <input
                      type="number"
                      value={otFormData.hourly_rate}
                      onChange={e => setOtFormData({ ...otFormData, hourly_rate: e.target.value })}
                      className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-200 outline-none font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                    Total Charges (₹) <span className="text-[10px] text-gray-500 font-normal">(Auto if blank)</span>
                  </label>
                  <input
                    type="number"
                    placeholder={`Auto: ₹${(parseFloat(otFormData.hours || 0) * parseFloat(otFormData.hourly_rate || 0))}`}
                    value={otFormData.total_charges}
                    onChange={e => setOtFormData({ ...otFormData, total_charges: e.target.value })}
                    className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2 text-sm text-amber-500 font-bold outline-none font-mono placeholder-gray-600"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                    Reason / Notes
                  </label>
                  <input
                    type="text"
                    value={otFormData.reason}
                    onChange={e => setOtFormData({ ...otFormData, reason: e.target.value })}
                    className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-200 outline-none"
                  />
                </div>

                {otFormError && (
                  <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-xl p-2.5 flex items-center gap-1.5">
                    <AlertCircle size={14} className="shrink-0" /> {otFormError}
                  </p>
                )}

                <div className="flex gap-3 pt-3 border-t border-white/5">
                  <button
                    type="button"
                    onClick={() => setShowOvertimeModal(false)}
                    className="flex-1 py-2.5 rounded-xl border border-white/10 text-gray-400 hover:text-gray-200 font-bold text-xs uppercase tracking-wider cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingOt}
                    className="flex-1 py-2.5 bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black text-xs uppercase tracking-wider rounded-xl cursor-pointer disabled:opacity-50"
                  >
                    {isSubmittingOt ? 'Logging...' : 'Save Overtime'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── MODAL 3: LOG ADVANCE / BONUS / DEDUCTION ── */}
      <AnimatePresence>
        {showAdjustmentModal && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4"
            onClick={() => setShowAdjustmentModal(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 10 }}
              className="bg-[#0f0f0f] border border-orange-500/20 rounded-2xl sm:rounded-3xl max-w-md w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex justify-between items-center border-b border-white/5 pb-3">
                <h3 className="font-serif font-black text-lg text-gray-100">
                  Log Advance, Bonus or Deduction
                </h3>
                <button onClick={() => setShowAdjustmentModal(false)} className="text-gray-500 hover:text-gray-300 cursor-pointer">
                  <XCircle size={18} />
                </button>
              </div>

              <form onSubmit={handleAdjFormSubmit} className="space-y-3.5">
                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                    Adjustment Type
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { key: 'advance', label: 'Advance', icon: Wallet },
                      { key: 'bonus', label: 'Bonus', icon: Gift },
                      { key: 'deduction', label: 'Deduction', icon: MinusCircle },
                    ].map(opt => {
                      const Icon = opt.icon;
                      const active = adjFormData.type === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setAdjFormData({ ...adjFormData, type: opt.key })}
                          className={`flex flex-col items-center justify-center gap-1 py-2.5 rounded-xl border text-xs font-bold cursor-pointer transition-all ${
                            active
                              ? 'bg-amber-500/15 border-amber-500 text-amber-400'
                              : 'bg-[#161616] border-white/10 text-gray-400 hover:text-gray-200'
                          }`}
                        >
                          <Icon size={15} />
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                    Select Staff Member <span className="text-amber-500">*</span>
                  </label>
                  <select
                    value={adjFormData.staff_id}
                    onChange={e => setAdjFormData({ ...adjFormData, staff_id: e.target.value })}
                    className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                  >
                    <option value="">-- Choose Staff --</option>
                    {staffList.map(s => (
                      <option key={s.id} value={s.id}>{s.name} ({s.role || 'Staff'})</option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      Amount (₹) <span className="text-amber-500">*</span>
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      required
                      placeholder="e.g. 2000"
                      value={adjFormData.amount}
                      onChange={e => setAdjFormData({ ...adjFormData, amount: e.target.value })}
                      className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2 text-sm text-amber-400 font-mono font-bold outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      Date
                    </label>
                    <input
                      type="date"
                      value={adjFormData.date}
                      onChange={e => setAdjFormData({ ...adjFormData, date: e.target.value })}
                      className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-200 outline-none font-bold"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                    Reason / Description <span className="text-amber-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Mid-month cash advance / Festival bonus / Uniform fine"
                    value={adjFormData.reason}
                    onChange={e => setAdjFormData({ ...adjFormData, reason: e.target.value })}
                    className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-200 outline-none"
                  />
                </div>

                {adjFormError && (
                  <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-xl p-2.5 flex items-center gap-1.5">
                    <AlertCircle size={14} className="shrink-0" /> {adjFormError}
                  </p>
                )}

                <div className="flex gap-3 pt-3 border-t border-white/5">
                  <button
                    type="button"
                    onClick={() => setShowAdjustmentModal(false)}
                    className="flex-1 py-2.5 rounded-xl border border-white/10 text-gray-400 hover:text-gray-200 font-bold text-xs uppercase tracking-wider cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingAdj}
                    className="flex-1 py-2.5 bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black text-xs uppercase tracking-wider rounded-xl cursor-pointer disabled:opacity-50"
                  >
                    {isSubmittingAdj ? 'Saving...' : 'Save Adjustment'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── MODAL 4: PAY SALARY SETTLEMENT ── */}
      <AnimatePresence>
        {payModalRow && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4"
            onClick={() => setPayModalRow(null)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 10 }}
              className="bg-[#0f0f0f] border border-emerald-500/25 rounded-2xl sm:rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex justify-between items-center border-b border-white/5 pb-3">
                <div>
                  <h3 className="font-serif font-black text-lg text-gray-100">Settle Monthly Salary</h3>
                  <p className="text-xs text-gray-500">{payModalRow.name} · {selectedMonth}</p>
                </div>
                <button onClick={() => setPayModalRow(null)} className="text-gray-500 hover:text-gray-300 cursor-pointer">
                  <XCircle size={18} />
                </button>
              </div>

              <div className="bg-[#161616] border border-white/5 rounded-2xl p-4 space-y-2 text-xs font-mono">
                <div className="flex justify-between text-gray-300">
                  <span>Base Earned ({payModalRow.payable_days}d)</span>
                  <span>₹{payModalRow.base_pay_earned}</span>
                </div>
                <div className="flex justify-between text-amber-400">
                  <span>+ Overtime ({payModalRow.overtime_hours}h)</span>
                  <span>+₹{payModalRow.overtime_charges}</span>
                </div>
                <div className="flex justify-between text-emerald-400">
                  <span>+ Bonuses</span>
                  <span>+₹{payModalRow.bonuses_total}</span>
                </div>
                <div className="flex justify-between text-orange-400">
                  <span>- Advances</span>
                  <span>-₹{payModalRow.advances_total}</span>
                </div>
                <div className="flex justify-between text-red-400">
                  <span>- Deductions</span>
                  <span>-₹{payModalRow.deductions_total}</span>
                </div>
                <div className="flex justify-between text-base font-black text-emerald-400 border-t border-white/10 pt-2 mt-2">
                  <span>NET PAYABLE</span>
                  <span>₹{payModalRow.total_payable.toLocaleString()}</span>
                </div>
              </div>

              <form onSubmit={handleConfirmPay} className="space-y-3.5">
                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                    Payment Method
                  </label>
                  <select
                    value={payForm.payment_method}
                    onChange={e => setPayForm({ ...payForm, payment_method: e.target.value })}
                    className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                  >
                    {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                    Reference / UTR / Note
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. GPay UTR 4312... or Handed Cash"
                    value={payForm.reference_note}
                    onChange={e => setPayForm({ ...payForm, reference_note: e.target.value })}
                    className="w-full bg-[#181818] border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-200 outline-none"
                  />
                </div>

                <div className="flex items-start gap-2 text-[11px] text-amber-400/90 bg-amber-500/10 border border-amber-500/20 rounded-xl p-2.5">
                  <ShieldAlert size={14} className="shrink-0 mt-0.5" />
                  <span>This locks in the payout snapshot for {selectedMonth}. You can void it later if needed.</span>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setPayModalRow(null)}
                    className="flex-1 py-2.5 rounded-xl border border-white/10 text-gray-400 font-bold text-xs uppercase cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingPay}
                    className="flex-1 py-2.5 bg-gradient-to-r from-emerald-600 to-emerald-500 text-black font-black text-xs uppercase tracking-wider rounded-xl cursor-pointer disabled:opacity-50"
                  >
                    {isSubmittingPay ? 'Settling...' : 'Confirm & Mark Paid'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── MODAL 5: PRINTABLE / WHATSAPP SALARY SLIP ── */}
      <AnimatePresence>
        {slipModalRow && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4"
            onClick={() => setSlipModalRow(null)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 10 }}
              className="bg-[#0f0f0f] border border-amber-500/25 rounded-2xl sm:rounded-3xl max-w-md w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex justify-between items-start border-b border-white/5 pb-3">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-amber-500 block">Monthly Salary Slip</span>
                  <h3 className="font-serif font-black text-xl text-gray-100">{slipModalRow.name}</h3>
                  <p className="text-xs text-gray-500">{slipModalRow.role} · {selectedMonth}</p>
                </div>
                <button onClick={() => setSlipModalRow(null)} className="text-gray-500 hover:text-gray-300 cursor-pointer">
                  <XCircle size={18} />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 bg-[#161616] rounded-2xl p-3.5 text-xs">
                <div><span className="text-gray-500 block text-[10px]">SHIFT</span><strong className="text-gray-200">{slipModalRow.default_shift || 'Full Day'}</strong></div>
                <div><span className="text-gray-500 block text-[10px]">WEEKLY OFF</span><strong className="text-gray-200">{slipModalRow.weekly_off || 'None'}</strong></div>
                <div><span className="text-gray-500 block text-[10px]">ATTENDANCE</span><strong className="text-gray-200 font-mono">{slipModalRow.present_days}P / {slipModalRow.half_days}H / {slipModalRow.absent_days}A / {slipModalRow.leave_days}L</strong></div>
                <div><span className="text-gray-500 block text-[10px]">PAYABLE DAYS</span><strong className="text-amber-400 font-mono">{slipModalRow.payable_days} / {slipModalRow.days_in_month}</strong></div>
              </div>

              <div className="space-y-2 text-xs font-mono bg-[#141414] border border-white/5 rounded-2xl p-4">
                <div className="flex justify-between text-gray-300">
                  <span>Base Pay (@ ₹{slipModalRow.daily_rate}/day)</span>
                  <span>₹{slipModalRow.base_pay_earned}</span>
                </div>
                <div className="flex justify-between text-amber-400">
                  <span>Overtime ({slipModalRow.overtime_hours} hrs)</span>
                  <span>+₹{slipModalRow.overtime_charges}</span>
                </div>
                <div className="flex justify-between text-emerald-400">
                  <span>Bonuses / Incentives</span>
                  <span>+₹{slipModalRow.bonuses_total}</span>
                </div>
                <div className="flex justify-between text-orange-400">
                  <span>Salary Advances</span>
                  <span>-₹{slipModalRow.advances_total}</span>
                </div>
                <div className="flex justify-between text-red-400">
                  <span>Deductions / Fines</span>
                  <span>-₹{slipModalRow.deductions_total}</span>
                </div>
                <div className="flex justify-between text-base font-black text-amber-400 border-t border-white/10 pt-2.5 mt-2">
                  <span>NET PAYABLE</span>
                  <span>₹{slipModalRow.total_payable.toLocaleString()}</span>
                </div>
                {slipModalRow.payout_status === 'paid' && slipModalRow.payout && (
                  <p className="text-[11px] text-emerald-400 text-right pt-1">
                    Paid via {slipModalRow.payout.payment_method}
                    {slipModalRow.payout.reference_note ? ` (${slipModalRow.payout.reference_note})` : ''}
                  </p>
                )}
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  onClick={() => handlePrintSlip(slipModalRow)}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-gray-100 font-bold text-xs uppercase tracking-wider cursor-pointer"
                >
                  <Printer size={14} /> Print Slip
                </button>
                <button
                  onClick={() => handleWhatsAppSlip(slipModalRow)}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-black font-black text-xs uppercase tracking-wider cursor-pointer"
                >
                  <MessageCircle size={14} /> WhatsApp
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AppDialog dialogState={dialogState} closeDialog={closeDialog} />
    </div>
  );
};

export default StaffRosterPage;
