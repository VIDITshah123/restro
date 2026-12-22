import { useState, useEffect, useCallback, useMemo } from 'react';
import api from '../../api';
import { useAuthStore } from '../../store';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Wallet, PlusCircle, MinusCircle, Lock, Printer, MessageCircle, Mail,
  CheckCircle2, AlertTriangle, Settings, KeyRound, History, RotateCcw,
  Trash2, Edit2, Calculator, Receipt, Eye, XCircle, RefreshCw, Clock, Power
} from 'lucide-react';
import { toISTFull } from '../../lib/utils';
import AppDialog, { useDialog } from '../../components/AppDialog';

const DENOMINATIONS = [500, 200, 100, 50, 20, 10];
const FLOAT_PRESETS = [0, 500, 1000, 2000, 5000];

const ShiftClosingPage = () => {
  const { role: userRole } = useAuthStore();
  const isAdmin = userRole === 'admin';

  const [currentShift, setCurrentShift] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  const [openingFloat, setOpeningFloat] = useState('1000');
  const [editingFloat, setEditingFloat] = useState(false);
  const [editFloatInput, setEditFloatInput] = useState('');

  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutReason, setPayoutReason] = useState('');

  const [actualCash, setActualCash] = useState('');
  const [closingNotes, setClosingNotes] = useState('');
  const [showDenomCalc, setShowDenomCalc] = useState(false);
  const [denomCounts, setDenomCounts] = useState({ 500: '', 200: '', 100: '', 50: '', 20: '', 10: '', coins: '' });

  const [activeSubTab, setActiveSubTab] = useState('payouts'); // 'payouts' | 'bills'
  const [inspectReport, setInspectReport] = useState(null);
  const [ownerContacts, setOwnerContacts] = useState({});

  // Restart / Reset Register Modal
  const [showRestartModal, setShowRestartModal] = useState(false);
  const [restartMode, setRestartMode] = useState('restart_shift'); // 'restart_shift' | 'reset_all'
  const [restartFloat, setRestartFloat] = useState('1000');
  const [isResetting, setIsResetting] = useState(false);

  // Store Settings & Admin PIN Modal
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [settings, setSettings] = useState({
    restaurant_name: 'Yummy Bites',
    google_review_url: '',
    owner_whatsapp: '',
    owner_email: '',
    whatsapp_country_code: '91'
  });
  const [adminPin, setAdminPin] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [storeClosingTime, setStoreClosingTime] = useState('04:00');
  const [storeClosed, setStoreClosed] = useState(false);
  const [savingTiming, setSavingTiming] = useState(false);

  const { showAlert, showConfirm, dialogState, closeDialog } = useDialog();

  const fetchShiftData = useCallback(async () => {
    setLoading(true);
    try {
      const [curRes, histRes, setRes] = await Promise.all([
        api.get('/shifts/current'),
        api.get('/shifts/history'),
        api.get('/settings')
      ]);
      const cur = curRes.data.data || null;
      const hist = histRes.data.data || [];
      setCurrentShift(cur);
      setHistory(hist);
      if (!cur && hist.length > 0 && hist[0].actual_counted_cash >= 0) {
        setOpeningFloat(String(hist[0].actual_counted_cash));
      }
      if (setRes.data?.data) {
        const sData = setRes.data.data;
        setSettings(prev => ({ ...prev, ...sData }));
        if (sData.storeClosingTime) setStoreClosingTime(sData.storeClosingTime);
        if (sData.storeClosed !== undefined) setStoreClosed(Boolean(sData.storeClosed));
      }
    } catch (err) {
      console.error('Error loading shift data:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchShiftData();
  }, [fetchShiftData]);

  const denomTotal = useMemo(() => {
    let total = 0;
    for (const d of DENOMINATIONS) {
      total += d * (parseInt(denomCounts[d], 10) || 0);
    }
    total += parseFloat(denomCounts.coins) || 0;
    return parseFloat(total.toFixed(2));
  }, [denomCounts]);

  const updateDenom = (key, val) => {
    const clean = key === 'coins' ? val : val.replace(/\D/g, '');
    const next = { ...denomCounts, [key]: clean };
    setDenomCounts(next);
    let sum = 0;
    for (const d of DENOMINATIONS) {
      sum += d * (parseInt(next[d], 10) || 0);
    }
    sum += parseFloat(next.coins) || 0;
    setActualCash(String(parseFloat(sum.toFixed(2))));
  };

  const handleOpenShift = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/shifts/open', { openingFloat: parseFloat(openingFloat) || 0 });
      setCurrentShift(res.data.data);
      setInspectReport(null);
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to open shift.', { title: 'Error', danger: true });
    }
  };

  const handleSaveEditedFloat = async (e) => {
    e.preventDefault();
    try {
      const res = await api.patch('/shifts/float', { openingFloat: parseFloat(editFloatInput) || 0 });
      setCurrentShift(res.data.data);
      setEditingFloat(false);
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to update opening float.', { title: 'Error', danger: true });
    }
  };

  const handleAddPayout = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/shifts/payout', {
        amount: parseFloat(payoutAmount),
        reason: payoutReason.trim()
      });
      setCurrentShift(res.data.data);
      setPayoutAmount('');
      setPayoutReason('');
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to record cash payout.', { title: 'Error', danger: true });
    }
  };

  const handleDeletePayout = async (payout) => {
    const ok = await showConfirm(`Remove cash payout of ₹${payout.amount} ("${payout.reason}")?`, {
      title: 'Delete Cash Payout',
      danger: true,
      confirmLabel: 'Remove'
    });
    if (!ok) return;
    try {
      const res = await api.delete(`/shifts/payout/${payout.id}`);
      setCurrentShift(res.data.data);
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to delete payout.', { title: 'Error', danger: true });
    }
  };

  const handleCloseShift = async (e) => {
    e.preventDefault();
    if (actualCash === '') return;
    const confirmed = await showConfirm(
      `Close Shift #${currentShift.id} with counted drawer cash ₹${actualCash}? This will lock the Z-Report.`,
      { title: 'Close Register Shift', confirmLabel: 'Generate Z-Report' }
    );
    if (!confirmed) return;

    try {
      const res = await api.post('/shifts/close', {
        actualCountedCash: parseFloat(actualCash),
        notes: closingNotes.trim()
      });
      setInspectReport(res.data.data);
      setOwnerContacts(res.data.ownerContacts || {});
      setCurrentShift(null);
      setActualCash('');
      setClosingNotes('');
      setDenomCounts({ 500: '', 200: '', 100: '', 50: '', 20: '', 10: '', coins: '' });
      fetchShiftData();
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to close shift.', { title: 'Error', danger: true });
    }
  };

  const handleResetRegister = async (e) => {
    e.preventDefault();
    setIsResetting(true);
    try {
      const payload = {
        mode: restartMode,
        ...(restartFloat !== '' ? { openingFloat: parseFloat(restartFloat) || 0 } : {})
      };
      const res = await api.post('/shifts/reset-register', payload);
      setShowRestartModal(false);
      setInspectReport(null);
      setActualCash('');
      setClosingNotes('');
      await showAlert(res.data?.message || 'Cash register restarted cleanly.', { title: 'Register Restarted' });
      fetchShiftData();
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to restart cash register.', { title: 'Error', danger: true });
    } finally {
      setIsResetting(false);
    }
  };

  const handleDeleteHistoryShift = async (rep) => {
    const ok = await showConfirm(`Delete closed Shift #${rep.id} Z-Report from history?`, {
      title: 'Delete Z-Report',
      danger: true,
      confirmLabel: 'Delete'
    });
    if (!ok) return;
    try {
      await api.delete(`/shifts/${rep.id}`);
      if (inspectReport?.id === rep.id) setInspectReport(null);
      fetchShiftData();
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to delete Z-Report.', { title: 'Error', danger: true });
    }
  };

  const handleSaveStoreTiming = async (overrideTime = storeClosingTime) => {
    setSavingTiming(true);
    try {
      const res = await api.put('/settings', { storeClosingTime: overrideTime });
      if (res.data?.data?.storeClosingTime) setStoreClosingTime(res.data.data.storeClosingTime);
      await showAlert(`Daily closing & KOT reset time updated to ${overrideTime}.`, { title: 'Closing Time Saved' });
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to update closing time.', { title: 'Error', danger: true });
    } finally {
      setSavingTiming(false);
    }
  };

  const handleCloseBusinessCycle = async () => {
    const ok = await showConfirm(
      'Close the active daily cycle now? Next incoming kitchen ticket will start fresh from KOT-001.',
      { title: 'Close Daily Cycle Now?', confirmLabel: 'Reset KOT Cycle', cancelLabel: 'Cancel' }
    );
    if (!ok) return;
    setSavingTiming(true);
    try {
      await api.put('/settings', { closeBusinessCycle: true });
      await showAlert('Business cycle closed. New orders will begin cleanly from KOT-001.', { title: 'Cycle Closed' });
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to close business cycle.', { title: 'Error', danger: true });
    } finally {
      setSavingTiming(false);
    }
  };

  const handleToggleStoreClosed = async () => {
    const nextClosed = !storeClosed;
    const ok = await showConfirm(
      nextClosed
        ? 'Closing the store manually pauses customer QR self-ordering and starts a fresh KOT-001 cycle when reopened. Continue?'
        : 'Reopen the store for customer QR ordering and live service?',
      {
        title: nextClosed ? 'Close Store Manually?' : 'Reopen Store Now?',
        confirmLabel: nextClosed ? 'Close Store' : 'Reopen Store',
        danger: nextClosed
      }
    );
    if (!ok) return;
    setSavingTiming(true);
    try {
      const res = await api.put('/settings', {
        storeClosed: nextClosed,
        ...(nextClosed ? { closeBusinessCycle: true } : {})
      });
      setStoreClosed(Boolean(res.data?.data?.storeClosed));
      await showAlert(
        nextClosed ? 'Store marked as CLOSED. Customers see the Store Closed notice.' : 'Store is now OPEN for service!',
        { title: nextClosed ? 'Store Closed' : 'Store Reopened' }
      );
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to toggle store status.', { title: 'Error', danger: true });
    } finally {
      setSavingTiming(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setStatusMessage('');
    try {
      await api.put('/settings', settings);
      if (adminPin.trim()) {
        await api.post('/auth/pin', { pin: adminPin.trim() });
      }
      setAdminPin('');
      setStatusMessage('Settings & PIN saved successfully.');
      setTimeout(() => { setStatusMessage(''); setShowSettingsModal(false); }, 1100);
    } catch (err) {
      setStatusMessage(err.response?.data?.message || 'Failed to save settings.');
    }
  };

  const formatZReportText = (rep) => {
    return [
      `*Z-REPORT (Shift #${rep.id}) — ${settings.restaurant_name || 'Yummy Bites'}*`,
      `Opened: ${toISTFull(rep.opened_at)} (${rep.opened_by})`,
      `Closed: ${toISTFull(rep.closed_at)} (${rep.closed_by})`,
      `--------------------------------`,
      `Opening Float: ₹${rep.opening_float}`,
      `Cash Sales: +₹${rep.cash_sales}`,
      `Online / UPI Sales: ₹${rep.online_sales}`,
      `Card Sales: ₹${rep.card_sales}`,
      `Total Discounts: ₹${rep.total_discounts}`,
      `Petty Cash Payouts: -₹${rep.total_payouts}`,
      `--------------------------------`,
      `Expected Drawer Cash: ₹${rep.expected_cash}`,
      `Actual Counted Cash: ₹${rep.actual_counted_cash}`,
      `*Variance: ${rep.variance >= 0 ? '+' : ''}₹${rep.variance}*`,
      rep.notes ? `Notes: ${rep.notes}` : null
    ].filter(Boolean).join('\n');
  };

  const sendZReportWhatsApp = (rep) => {
    const phone = (ownerContacts.owner_whatsapp || settings.owner_whatsapp || '').replace(/\D/g, '');
    const code = ownerContacts.whatsapp_country_code || settings.whatsapp_country_code || '91';
    const fullPhone = phone.length === 10 ? `${code}${phone}` : phone;
    const text = formatZReportText(rep);
    const url = fullPhone
      ? `https://wa.me/${fullPhone}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const sendZReportEmail = (rep) => {
    const emailTo = ownerContacts.owner_email || settings.owner_email || '';
    const subject = encodeURIComponent(`Z-Report Shift #${rep.id} - ${settings.restaurant_name || 'Yummy Bites'}`);
    const body = encodeURIComponent(formatZReportText(rep).replace(/\*/g, ''));
    window.location.href = `mailto:${emailTo}?subject=${subject}&body=${body}`;
  };

  const printZReport = (rep) => {
    const win = window.open('', '_blank', 'width=440,height=660');
    if (!win) return;
    const payoutsHtml = (rep.payouts || []).length
      ? `<ul>${rep.payouts.map(p => `<li>${p.reason}: -₹${p.amount}</li>`).join('')}</ul>`
      : '<p style="color:#666;font-size:12px;">No petty cash payouts</p>';
    win.document.open();
    win.document.write(`<!doctype html><html><head><title>Z-Report #${rep.id}</title>
      <style>
        body { font-family: monospace; padding: 20px; max-width: 380px; margin: 0 auto; color: #111; }
        h2 { margin: 0 0 4px; } .sub { font-size: 11px; color: #555; margin-bottom: 12px; }
        .row { display: flex; justify-content: space-between; padding: 5px 0; border-bottom: 1px dashed #ddd; font-size: 13px; }
        .bold { font-weight: bold; } .tot { font-size: 15px; font-weight: bold; border-top: 2px solid #111; padding-top: 8px; margin-top: 8px; }
      </style></head><body>
      <h2>${settings.restaurant_name || 'Yummy Bites'} — Z-REPORT</h2>
      <div class="sub">Shift #${rep.id}<br/>Opened: ${toISTFull(rep.opened_at)} (${rep.opened_by})<br/>Closed: ${toISTFull(rep.closed_at)} (${rep.closed_by})</div>
      <div class="row"><span>Opening Float</span><span>₹${rep.opening_float}</span></div>
      <div class="row"><span>Cash Sales</span><span>+₹${rep.cash_sales}</span></div>
      <div class="row"><span>Petty Cash Payouts</span><span>-₹${rep.total_payouts}</span></div>
      <div class="row bold"><span>Expected Drawer Cash</span><span>₹${rep.expected_cash}</span></div>
      <div class="row bold"><span>Actual Counted Cash</span><span>₹${rep.actual_counted_cash}</span></div>
      <div class="row bold"><span>Variance</span><span>${rep.variance >= 0 ? '+' : ''}₹${rep.variance}</span></div>
      <div class="tot"></div>
      <div class="row"><span>Online / UPI Sales</span><span>₹${rep.online_sales}</span></div>
      <div class="row"><span>Card Sales</span><span>₹${rep.card_sales}</span></div>
      <div class="row"><span>Total Discounts Given</span><span>₹${rep.total_discounts}</span></div>
      <h4 style="margin:14px 0 4px;">Payout Details</h4>${payoutsHtml}
      ${rep.notes ? `<p><strong>Notes:</strong> ${rep.notes}</p>` : ''}
      <script>window.onload = () => window.print();</script>
      </body></html>`);
    win.document.close();
  };

  const liveVariance = currentShift && actualCash !== ''
    ? parseFloat(((parseFloat(actualCash) || 0) - (currentShift.expectedCash || 0)).toFixed(2))
    : null;

  return (
    <div className="p-4 sm:p-6 lg:p-8 min-h-screen bg-[#0a0a0a] text-gray-200 space-y-6">
      {/* Header */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-serif font-black bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-600 bg-clip-text text-transparent tracking-tight">
            Cash Register & Z-Report
          </h1>
          <p className="text-gray-500 text-xs mt-1 uppercase tracking-widest">
            Live Drawer Reconciliation, Petty Cash Payouts & Shift Closings
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={fetchShiftData}
            className="flex items-center gap-1.5 bg-[#141414] border border-white/10 hover:bg-white/5 text-gray-300 font-bold px-3.5 py-2.5 rounded-xl text-xs uppercase tracking-wider cursor-pointer transition-all"
          >
            <RefreshCw size={14} /> Refresh
          </button>
          {isAdmin && (
            <button
              onClick={() => {
                setRestartMode(currentShift ? 'restart_shift' : 'reset_all');
                setRestartFloat(currentShift ? String(currentShift.opening_float) : '1000');
                setShowRestartModal(true);
              }}
              className="flex items-center gap-1.5 bg-red-500/10 border border-red-500/25 hover:bg-red-500/20 text-red-300 font-bold px-3.5 py-2.5 rounded-xl text-xs uppercase tracking-wider cursor-pointer transition-all"
            >
              <RotateCcw size={14} /> Restart Register
            </button>
          )}
          <button
            onClick={() => setShowSettingsModal(true)}
            className="flex items-center gap-2 bg-[#141414] border border-amber-500/30 hover:bg-amber-500/10 text-amber-400 font-bold px-4 py-2.5 rounded-xl text-xs uppercase tracking-wider cursor-pointer transition-all"
          >
            <Settings size={15} /> Store Settings & PIN
          </button>
        </div>
      </motion.div>

      {/* Closed Z-Report Receipt Banner / Inspector */}
      {inspectReport && (
        <div className="bg-[#0f0f0f] border-2 border-emerald-500/30 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex justify-between items-start flex-wrap gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 size={22} className="text-emerald-400 shrink-0" />
              <div>
                <h2 className="text-lg font-serif font-black text-white">Z-Report — Shift #{inspectReport.id}</h2>
                <p className="text-xs text-gray-400">
                  {toISTFull(inspectReport.opened_at)} → {toISTFull(inspectReport.closed_at)} · Closed by {inspectReport.closed_by}
                </p>
              </div>
            </div>
            <div className="flex gap-2 flex-wrap">
              <button
                onClick={() => sendZReportWhatsApp(inspectReport)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-black font-black text-xs uppercase tracking-wider cursor-pointer"
              >
                <MessageCircle size={14} /> WhatsApp
              </button>
              <button
                onClick={() => sendZReportEmail(inspectReport)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-500/20 border border-blue-500/30 text-blue-300 font-bold text-xs uppercase tracking-wider cursor-pointer"
              >
                <Mail size={14} /> Email
              </button>
              <button
                onClick={() => printZReport(inspectReport)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 border border-white/10 text-gray-200 font-bold text-xs uppercase tracking-wider cursor-pointer"
              >
                <Printer size={14} /> Print Z-Report
              </button>
              <button
                onClick={() => setInspectReport(null)}
                className="p-2 rounded-xl text-gray-500 hover:text-gray-300 cursor-pointer"
                title="Dismiss"
              >
                <XCircle size={18} />
              </button>
            </div>
          </div>

          <div className="bg-[#141414] border border-white/5 rounded-xl px-4 py-3 text-xs font-mono text-gray-300 flex flex-wrap items-center gap-2">
            <span>Float <strong>₹{inspectReport.opening_float}</strong></span>
            <span className="text-gray-600">+</span>
            <span className="text-emerald-400">Cash Sales <strong>₹{inspectReport.cash_sales}</strong></span>
            <span className="text-gray-600">−</span>
            <span className="text-red-400">Payouts <strong>₹{inspectReport.total_payouts}</strong></span>
            <span className="text-gray-600">=</span>
            <span className="text-amber-400 font-black">Expected ₹{inspectReport.expected_cash}</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="bg-[#141414] rounded-xl p-3 border border-white/5">
              <span className="text-gray-500 block">Expected Cash</span>
              <span className="text-base font-black text-white font-mono">₹{inspectReport.expected_cash}</span>
            </div>
            <div className="bg-[#141414] rounded-xl p-3 border border-white/5">
              <span className="text-gray-500 block">Actual Counted</span>
              <span className="text-base font-black text-amber-400 font-mono">₹{inspectReport.actual_counted_cash}</span>
            </div>
            <div className="bg-[#141414] rounded-xl p-3 border border-white/5">
              <span className="text-gray-500 block">Variance</span>
              <span className={`text-base font-black font-mono ${inspectReport.variance === 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                {inspectReport.variance >= 0 ? '+' : ''}₹{inspectReport.variance}
              </span>
            </div>
            <div className="bg-[#141414] rounded-xl p-3 border border-white/5">
              <span className="text-gray-500 block">Online / Card</span>
              <span className="text-base font-black text-blue-400 font-mono">₹{(inspectReport.online_sales || 0) + (inspectReport.card_sales || 0)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Open Shift OR Active Shift View */}
      {!loading && !currentShift ? (
        <div className="bg-[#0f0f0f] border border-white/10 rounded-2xl p-6 sm:p-8 max-w-lg">
          <div className="flex items-center gap-2.5 mb-2">
            <Wallet size={22} className="text-amber-500" />
            <h2 className="text-lg font-serif font-black text-white">Open New Register Shift</h2>
          </div>
          <p className="text-xs text-gray-400 mb-5">
            Set the starting cash inside your drawer. Cash sales added during this shift plus this opening float minus petty expenses equal your expected closing cash.
          </p>
          <form onSubmit={handleOpenShift} className="space-y-4">
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">Opening Cash Float (₹)</label>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setOpeningFloat(String(history[0].actual_counted_cash))}
                    className="text-[11px] font-bold text-amber-400 hover:underline cursor-pointer"
                  >
                    Carry over Shift #{history[0].id} (₹{history[0].actual_counted_cash})
                  </button>
                )}
              </div>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={openingFloat}
                onChange={e => setOpeningFloat(e.target.value)}
                className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-4 py-3 text-lg font-black font-mono text-amber-400 outline-none focus:border-amber-500/50"
              />
              <div className="flex flex-wrap gap-1.5 mt-2.5">
                {FLOAT_PRESETS.map(p => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setOpeningFloat(String(p))}
                    className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-amber-500/15 border border-white/10 text-xs font-mono font-bold text-gray-300 cursor-pointer"
                  >
                    ₹{p.toLocaleString('en-IN')}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black text-xs uppercase tracking-wider cursor-pointer flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(245,158,11,0.25)]"
            >
              <PlusCircle size={15} /> Start Register Shift
            </button>
          </form>
        </div>
      ) : currentShift && (
        <div className="space-y-5">
          {/* Logical Cash Drawer Equation Strip */}
          <div className="bg-[#0f0f0f] border border-amber-500/20 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs sm:text-sm font-mono">
              <div className="bg-[#161616] border border-white/10 rounded-xl px-3 py-2">
                <span className="text-[10px] text-gray-500 uppercase block">Opening Float</span>
                <div className="flex items-center gap-1.5">
                  <strong className="text-gray-100">₹{currentShift.opening_float}</strong>
                  {!editingFloat ? (
                    <button
                      type="button"
                      onClick={() => { setEditFloatInput(String(currentShift.opening_float)); setEditingFloat(true); }}
                      className="text-gray-500 hover:text-amber-400 cursor-pointer"
                      title="Adjust Opening Float"
                    >
                      <Edit2 size={11} />
                    </button>
                  ) : (
                    <form onSubmit={handleSaveEditedFloat} className="inline-flex items-center gap-1">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        autoFocus
                        value={editFloatInput}
                        onChange={e => setEditFloatInput(e.target.value)}
                        className="w-20 bg-[#0a0a0a] border border-amber-500/50 rounded px-1.5 py-0.5 text-xs text-amber-400 outline-none"
                      />
                      <button type="submit" className="text-[10px] px-1.5 py-0.5 bg-amber-500 text-black font-black rounded cursor-pointer">OK</button>
                      <button type="button" onClick={() => setEditingFloat(false)} className="text-[10px] text-gray-500 cursor-pointer">×</button>
                    </form>
                  )}
                </div>
              </div>
              <span className="text-gray-500 font-black">+</span>
              <div className="bg-[#161616] border border-white/10 rounded-xl px-3 py-2">
                <span className="text-[10px] text-gray-500 uppercase block">Cash Sales</span>
                <strong className="text-emerald-400">₹{currentShift.cashSales}</strong>
              </div>
              <span className="text-gray-500 font-black">−</span>
              <div className="bg-[#161616] border border-white/10 rounded-xl px-3 py-2">
                <span className="text-[10px] text-gray-500 uppercase block">Cash Payouts</span>
                <strong className="text-red-400">₹{currentShift.totalPayouts}</strong>
              </div>
              <span className="text-gray-500 font-black">=</span>
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-3.5 py-2">
                <span className="text-[10px] text-amber-400 uppercase block font-bold">Expected in Drawer</span>
                <strong className="text-amber-400 text-base">₹{currentShift.expectedCash}</strong>
              </div>
            </div>

            <div className="text-xs text-gray-400 font-mono">
              <span className="block font-bold text-gray-200">Active Shift #{currentShift.id}</span>
              <span className="text-[11px] text-gray-500">Opened {toISTFull(currentShift.opened_at)} · {currentShift.billCount || 0} bills</span>
            </div>
          </div>

          {/* Non-Cash & Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Online / UPI Sales', val: `₹${currentShift.onlineSales || 0}`, cls: 'text-blue-400' },
              { label: 'Card Sales', val: `₹${currentShift.cardSales || 0}`, cls: 'text-purple-400' },
              { label: 'Total Collected (All Modes)', val: `₹${currentShift.totalSales || 0}`, cls: 'text-emerald-400' },
              { label: 'Discounts / Taxes', val: `₹${currentShift.totalDiscounts || 0} / ₹${currentShift.taxCollected || 0}`, cls: 'text-orange-400' },
            ].map(card => (
              <div key={card.label} className="bg-[#0f0f0f] border border-white/5 rounded-2xl p-4">
                <p className="text-[10px] text-gray-500 uppercase tracking-widest font-bold mb-1">{card.label}</p>
                <p className={`text-lg sm:text-xl font-black font-mono ${card.cls}`}>{card.val}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Left Card: Tabbed Petty Payouts & Shift Bills */}
            <div className="bg-[#0f0f0f] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2 border-b border-white/5 pb-3">
                <button
                  onClick={() => setActiveSubTab('payouts')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold uppercase cursor-pointer ${
                    activeSubTab === 'payouts' ? 'bg-red-500/15 text-red-300 border border-red-500/30' : 'text-gray-400 hover:text-gray-200'
                  }`}
                >
                  <MinusCircle size={14} /> Cash Payouts ({(currentShift.payouts || []).length})
                </button>
                <button
                  onClick={() => setActiveSubTab('bills')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold uppercase cursor-pointer ${
                    activeSubTab === 'bills' ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30' : 'text-gray-400 hover:text-gray-200'
                  }`}
                >
                  <Receipt size={14} /> Bills in Shift ({currentShift.billCount || 0})
                </button>
              </div>

              {activeSubTab === 'payouts' ? (
                <>
                  <form onSubmit={handleAddPayout} className="flex flex-wrap gap-2">
                    <input
                      type="number"
                      min="1"
                      step="any"
                      required
                      value={payoutAmount}
                      onChange={e => setPayoutAmount(e.target.value)}
                      placeholder="Amount ₹"
                      className="w-28 bg-[#181818] border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-200 outline-none focus:border-amber-500/50 font-mono"
                    />
                    <input
                      type="text"
                      required
                      value={payoutReason}
                      onChange={e => setPayoutReason(e.target.value)}
                      placeholder="Expense reason (Milk, Ice, Tips...)"
                      className="flex-1 min-w-[160px] bg-[#181818] border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 font-bold text-xs uppercase cursor-pointer"
                    >
                      Record Payout
                    </button>
                  </form>

                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {(currentShift.payouts || []).length === 0 ? (
                      <p className="text-xs text-gray-600 italic py-6 text-center">No petty cash payouts recorded in this shift.</p>
                    ) : (
                      currentShift.payouts.map(p => (
                        <div key={p.id} className="flex justify-between items-center bg-[#141414] border border-white/5 rounded-xl px-3.5 py-2.5 text-xs">
                          <div>
                            <p className="font-bold text-gray-200">{p.reason}</p>
                            <p className="text-[10px] text-gray-500">{p.recorded_by} · {toISTFull(p.created_at)}</p>
                          </div>
                          <div className="flex items-center gap-2.5">
                            <span className="font-black font-mono text-red-400">-₹{p.amount}</span>
                            <button
                              type="button"
                              onClick={() => handleDeletePayout(p)}
                              className="p-1 text-red-400/60 hover:text-red-400 hover:bg-red-500/10 rounded cursor-pointer"
                              title="Delete payout"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {(currentShift.bills || []).length === 0 ? (
                    <p className="text-xs text-gray-600 italic py-8 text-center">No settled bills yet in this shift.</p>
                  ) : (
                    currentShift.bills.map(b => (
                      <div key={b.id} className="flex justify-between items-center bg-[#141414] border border-white/5 rounded-xl px-3.5 py-2.5 text-xs">
                        <div>
                          <span className="font-bold text-gray-200">Order #{b.order_number || b.id}</span>
                          <span className="text-gray-500 ml-2">({b.table_number})</span>
                          <span className="block text-[10px] text-gray-500">
                            {b.payment_method || 'Cash'} · {toISTFull(b.updated_at)}
                            {b.discount_amount > 0 ? ` · Disc -₹${b.discount_amount}` : ''}
                          </span>
                        </div>
                        <span className="font-mono font-black text-emerald-400">₹{b.total_amount}</span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Right Card: Count & Close Day / Generate Z-Report */}
            <div className="bg-[#0f0f0f] border border-amber-500/20 rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Lock size={18} className="text-amber-400" />
                  <h3 className="text-base font-serif font-black text-white">Count Cash & Close Shift</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDenomCalc(c => !c)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    showDenomCalc ? 'bg-amber-500/15 text-amber-400 border-amber-500/30' : 'bg-white/5 text-gray-400 border-white/10'
                  }`}
                >
                  <Calculator size={12} /> {showDenomCalc ? 'Hide Note Counter' : 'Note Counter'}
                </button>
              </div>

              {showDenomCalc && (
                <div className="bg-[#141414] border border-white/10 rounded-xl p-3 space-y-2">
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 text-xs">
                    {DENOMINATIONS.map(d => (
                      <div key={d} className="bg-[#1a1a1a] border border-white/5 rounded-lg p-2">
                        <label className="text-[10px] font-bold text-gray-400 block">₹{d} notes</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          placeholder="0"
                          value={denomCounts[d]}
                          onChange={e => updateDenom(d, e.target.value)}
                          className="w-full bg-transparent text-sm font-mono font-bold text-amber-400 outline-none mt-0.5"
                        />
                      </div>
                    ))}
                    <div className="bg-[#1a1a1a] border border-white/5 rounded-lg p-2">
                      <label className="text-[10px] font-bold text-gray-400 block">Coins / ₹1–5</label>
                      <input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={denomCounts.coins}
                        onChange={e => updateDenom('coins', e.target.value)}
                        className="w-full bg-transparent text-sm font-mono font-bold text-amber-400 outline-none mt-0.5"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-right font-mono text-gray-400">
                    Counted Sum: <strong className="text-amber-400">₹{denomTotal}</strong>
                  </p>
                </div>
              )}

              <form onSubmit={handleCloseShift} className="space-y-4">
                <div>
                  <div className="flex justify-between items-center mb-1.5">
                    <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                      Actual Counted Cash (₹) *
                    </label>
                    <button
                      type="button"
                      onClick={() => setActualCash(String(currentShift.expectedCash))}
                      className="text-[11px] font-bold text-emerald-400 hover:underline cursor-pointer"
                    >
                      Exact Match (₹{currentShift.expectedCash})
                    </button>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={actualCash}
                    onChange={e => setActualCash(e.target.value)}
                    placeholder={`Expected: ₹${currentShift.expectedCash}`}
                    className="w-full bg-[#181818] border border-white/10 rounded-xl px-4 py-3 text-lg font-black font-mono text-amber-400 outline-none focus:border-amber-500/50"
                  />
                </div>

                {liveVariance !== null && (
                  <div className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-between ${
                    liveVariance === 0
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                      : 'bg-red-500/10 border-red-500/30 text-red-300'
                  }`}>
                    <span className="flex items-center gap-1.5">
                      {liveVariance !== 0 && <AlertTriangle size={14} />}
                      Variance ({liveVariance === 0 ? 'Exact Match ✓' : liveVariance > 0 ? 'Cash Surplus' : 'Cash Shortage'})
                    </span>
                    <span className="font-mono">{liveVariance >= 0 ? '+' : ''}₹{liveVariance}</span>
                  </div>
                )}

                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1.5">Closing / Handover Notes</label>
                  <input
                    type="text"
                    value={closingNotes}
                    onChange={e => setClosingNotes(e.target.value)}
                    placeholder="Optional discrepancy or shift handover notes..."
                    className="w-full bg-[#181818] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black text-xs uppercase tracking-wider cursor-pointer shadow-[0_0_15px_rgba(245,158,11,0.25)]"
                >
                  Close Shift & Generate Z-Report
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Past Z-Reports History */}
      <div className="bg-[#0f0f0f] border border-white/5 rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-white/5 flex justify-between items-center gap-2">
          <div className="flex items-center gap-2">
            <History size={16} className="text-amber-500" />
            <h3 className="text-sm font-black uppercase tracking-widest text-gray-200">Past Shift Closings (Z-Reports)</h3>
          </div>
          <span className="text-xs text-gray-500 font-mono">{history.length} shifts</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[920px]">
            <thead>
              <tr className="border-b border-white/5 text-gray-500 uppercase tracking-wider bg-[#121212]">
                <th className="px-4 py-3">Shift</th>
                <th className="px-4 py-3">Closed At</th>
                <th className="px-4 py-3">Float</th>
                <th className="px-4 py-3">Cash Sales</th>
                <th className="px-4 py-3">Digital / Card</th>
                <th className="px-4 py-3">Payouts</th>
                <th className="px-4 py-3">Expected</th>
                <th className="px-4 py-3">Counted</th>
                <th className="px-4 py-3">Variance</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-5 py-10 text-center text-gray-600 italic">No closed shifts yet.</td>
                </tr>
              ) : (
                history.map(rep => (
                  <tr key={rep.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3 font-bold text-gray-200 font-mono">#{rep.id}</td>
                    <td className="px-4 py-3 text-gray-400 whitespace-nowrap">{toISTFull(rep.closed_at)}</td>
                    <td className="px-4 py-3 text-gray-300 font-mono">₹{rep.opening_float}</td>
                    <td className="px-4 py-3 text-emerald-400 font-bold font-mono">+₹{rep.cash_sales}</td>
                    <td className="px-4 py-3 text-blue-400 font-bold font-mono">₹{(rep.online_sales || 0) + (rep.card_sales || 0)}</td>
                    <td className="px-4 py-3 text-red-400 font-mono">-₹{rep.total_payouts}</td>
                    <td className="px-4 py-3 text-gray-200 font-bold font-mono">₹{rep.expected_cash}</td>
                    <td className="px-4 py-3 text-amber-400 font-bold font-mono">₹{rep.actual_counted_cash}</td>
                    <td className={`px-4 py-3 font-black font-mono ${rep.variance === 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      {rep.variance >= 0 ? '+' : ''}₹{rep.variance}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => setInspectReport(rep)}
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10 cursor-pointer"
                          title="View & Print Z-Report"
                        >
                          <Eye size={12} />
                        </button>
                        <button
                          onClick={() => sendZReportWhatsApp(rep)}
                          className="px-2 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20 cursor-pointer inline-flex items-center gap-1"
                        >
                          <MessageCircle size={11} /> WA
                        </button>
                        {isAdmin && (
                          <button
                            onClick={() => handleDeleteHistoryShift(rep)}
                            className="p-1.5 rounded-lg text-red-400/60 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                            title="Delete Z-Report"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Restart / Reset Cash Register Modal */}
      <AnimatePresence>
        {showRestartModal && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4"
            onClick={() => setShowRestartModal(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[#0f0f0f] border border-red-500/25 rounded-2xl p-5 sm:p-6 w-full max-w-md shadow-2xl space-y-4"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex justify-between items-center border-b border-white/5 pb-3">
                <h2 className="text-lg font-serif font-black text-white flex items-center gap-2">
                  <RotateCcw size={18} className="text-red-400" /> Restart Cash Register
                </h2>
                <button onClick={() => setShowRestartModal(false)} className="text-gray-500 hover:text-gray-300 cursor-pointer">
                  <XCircle size={18} />
                </button>
              </div>

              <form onSubmit={handleResetRegister} className="space-y-4">
                <div className="space-y-2">
                  <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${
                    restartMode === 'restart_shift' ? 'bg-amber-500/10 border-amber-500/40' : 'bg-[#161616] border-white/10'
                  }`}>
                    <input
                      type="radio"
                      name="rmode"
                      checked={restartMode === 'restart_shift'}
                      onChange={() => setRestartMode('restart_shift')}
                      className="mt-1 accent-amber-500"
                    />
                    <div className="text-xs">
                      <span className="font-bold text-gray-100 block">Restart Active Shift Only</span>
                      <span className="text-gray-400">Clears current shift&apos;s payouts and resets its start time & opening float. Keeps past Z-Reports intact.</span>
                    </div>
                  </label>

                  <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${
                    restartMode === 'reset_all' ? 'bg-red-500/10 border-red-500/40' : 'bg-[#161616] border-white/10'
                  }`}>
                    <input
                      type="radio"
                      name="rmode"
                      checked={restartMode === 'reset_all'}
                      onChange={() => setRestartMode('reset_all')}
                      className="mt-1 accent-red-500"
                    />
                    <div className="text-xs">
                      <span className="font-bold text-red-300 block">Reset Full Cash Register Module</span>
                      <span className="text-gray-400">Clears all past closed Z-Reports & payouts and restarts numbering cleanly from Shift #1.</span>
                    </div>
                  </label>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase block mb-1">
                    {restartMode === 'reset_all'
                      ? 'Optional Starting Float for Shift #1 (leave blank to stay closed)'
                      : 'Fresh Opening Float (₹)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={restartFloat}
                    onChange={e => setRestartFloat(e.target.value)}
                    placeholder="e.g. 1000"
                    className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm font-mono font-bold text-amber-400 outline-none"
                  />
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowRestartModal(false)}
                    className="flex-1 py-2.5 border border-white/10 text-gray-400 rounded-xl text-xs font-bold uppercase cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isResetting}
                    className="flex-1 py-2.5 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-black uppercase cursor-pointer disabled:opacity-50"
                  >
                    {isResetting ? 'Restarting...' : 'Confirm Restart'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Store Settings & Admin PIN Modal */}
      {showSettingsModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setShowSettingsModal(false)}>
          <div className="bg-[#0f0f0f] border border-amber-500/20 rounded-2xl p-6 w-full max-w-md shadow-2xl space-y-4" onClick={e => e.stopPropagation()}>
            <h2 className="text-lg font-serif font-black text-white">Store Settings & Quick-Switch PIN</h2>
            <form onSubmit={handleSaveSettings} className="space-y-3.5">
              <div>
                <label className="text-[11px] font-bold text-gray-400 uppercase block mb-1">Restaurant Name</label>
                <input
                  type="text"
                  value={settings.restaurant_name || ''}
                  onChange={e => setSettings({ ...settings, restaurant_name: e.target.value })}
                  className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-400 uppercase block mb-1">Google Maps Review URL (for 4–5★ Funnel)</label>
                <input
                  type="url"
                  value={settings.google_review_url || ''}
                  onChange={e => setSettings({ ...settings, google_review_url: e.target.value })}
                  placeholder="https://g.page/r/.../review"
                  className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase block mb-1">Owner WhatsApp</label>
                  <input
                    type="tel"
                    value={settings.owner_whatsapp || ''}
                    onChange={e => setSettings({ ...settings, owner_whatsapp: e.target.value })}
                    placeholder="9876543210"
                    className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase block mb-1">Owner Email</label>
                  <input
                    type="email"
                    value={settings.owner_email || ''}
                    onChange={e => setSettings({ ...settings, owner_email: e.target.value })}
                    placeholder="owner@restro.com"
                    className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                  />
                </div>
              </div>
              <div className="pt-2 border-t border-white/10">
                <label className="text-[11px] font-bold text-amber-400 uppercase flex items-center gap-1.5 mb-1">
                  <KeyRound size={12} /> Set Your 4-Digit Quick-Switch PIN (Optional)
                </label>
                <input
                  type="password"
                  maxLength={4}
                  pattern="\d{4}"
                  value={adminPin}
                  onChange={e => setAdminPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="4 digits (e.g. 1234)"
                  className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm font-mono text-gray-200 outline-none focus:border-amber-500/50"
                />
              </div>

              {statusMessage && <p className="text-xs font-bold text-amber-400">{statusMessage}</p>}

              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setShowSettingsModal(false)} className="flex-1 py-2.5 border border-white/10 text-gray-400 rounded-xl text-xs font-bold uppercase cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="flex-1 py-2.5 bg-gradient-to-r from-amber-600 to-amber-500 text-black rounded-xl text-xs font-black uppercase cursor-pointer">
                  Save Settings
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Store Closing Time, Business Cycle & Manual Open/Close Card */}
      {isAdmin && (
        <div className="bg-[#0f0f0f] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 pb-4">
            <div className="flex items-center gap-2.5">
              <div className={`p-2 rounded-xl border ${storeClosed ? 'bg-rose-500/15 border-rose-500/30 text-rose-400' : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'}`}>
                <Clock size={18} />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-serif font-black text-white">Store Closing Time &amp; Daily KOT Cycle</h2>
                <p className="text-xs text-gray-500">
                  KOT counter resets automatically every day at your closing time (default 04:00 AM), or whenever you close the store/cycle manually.
                </p>
              </div>
            </div>
            <span className={`px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider border ${
              storeClosed ? 'bg-rose-500/15 border-rose-500/35 text-rose-300' : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
            }`}>
              {storeClosed ? 'Store Closed' : 'Store Open'}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-end">
            <div className="space-y-2.5">
              <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block">
                Daily Closing / KOT Reset Time (IST)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="time"
                  value={storeClosingTime}
                  onChange={e => setStoreClosingTime(e.target.value)}
                  className="bg-[#181818] border border-white/10 rounded-xl px-3.5 py-2 text-sm font-mono font-bold text-amber-400 outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  disabled={savingTiming}
                  onClick={() => handleSaveStoreTiming(storeClosingTime)}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-black font-black text-xs uppercase tracking-wider rounded-xl cursor-pointer disabled:opacity-50"
                >
                  Save Time
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  { label: '11:30 PM', val: '23:30' },
                  { label: '12:00 AM', val: '00:00' },
                  { label: '1:00 AM', val: '01:00' },
                  { label: '2:00 AM', val: '02:00' },
                  { label: '4:00 AM (Default)', val: '04:00' }
                ].map(p => (
                  <button
                    key={p.val}
                    type="button"
                    disabled={savingTiming}
                    onClick={() => { setStoreClosingTime(p.val); handleSaveStoreTiming(p.val); }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-all ${
                      storeClosingTime === p.val
                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                        : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 lg:justify-end">
              <button
                type="button"
                disabled={savingTiming}
                onClick={handleCloseBusinessCycle}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-gray-200 text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
              >
                <RotateCcw size={14} className="text-amber-400" />
                End Today&apos;s Cycle (Reset KOT #001)
              </button>
              <button
                type="button"
                disabled={savingTiming}
                onClick={handleToggleStoreClosed}
                className={`flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider border cursor-pointer disabled:opacity-50 ${
                  storeClosed
                    ? 'bg-emerald-500 hover:bg-emerald-400 text-black border-emerald-400'
                    : 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border-rose-500/35'
                }`}
              >
                <Power size={14} />
                {storeClosed ? 'Reopen Store' : 'Close Store Manually'}
              </button>
            </div>
          </div>
        </div>
      )}

      <AppDialog dialogState={dialogState} closeDialog={closeDialog} />
    </div>
  );
};

export default ShiftClosingPage;
