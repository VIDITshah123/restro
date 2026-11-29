import { useState, useEffect, useCallback } from 'react';
import api from '../../api';
import { motion } from 'framer-motion';
import {
  Wallet, PlusCircle, MinusCircle, Lock, Printer, MessageCircle, Mail,
  CheckCircle2, AlertTriangle, Settings, KeyRound, History
} from 'lucide-react';
import { toISTFull } from '../../lib/utils';

const ShiftClosingPage = () => {
  const [currentShift, setCurrentShift] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  const [openingFloat, setOpeningFloat] = useState('1000');
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutReason, setPayoutReason] = useState('');
  const [actualCash, setActualCash] = useState('');
  const [closingNotes, setClosingNotes] = useState('');
  const [lastClosedReport, setLastClosedReport] = useState(null);
  const [ownerContacts, setOwnerContacts] = useState({});

  // Restaurant Settings & Admin PIN state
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

  const fetchShiftData = useCallback(async () => {
    setLoading(true);
    try {
      const [curRes, histRes, setRes] = await Promise.all([
        api.get('/shifts/current'),
        api.get('/shifts/history'),
        api.get('/settings')
      ]);
      setCurrentShift(curRes.data.data || null);
      setHistory(histRes.data.data || []);
      if (setRes.data?.data) setSettings(prev => ({ ...prev, ...setRes.data.data }));
    } catch (err) {
      console.error('Error loading shift data:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchShiftData();
  }, [fetchShiftData]);

  const handleOpenShift = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/shifts/open', { openingFloat: parseFloat(openingFloat) || 0 });
      setCurrentShift(res.data.data);
      setLastClosedReport(null);
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to open shift.');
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
      alert(err.response?.data?.message || 'Failed to record cash payout.');
    }
  };

  const handleCloseShift = async (e) => {
    e.preventDefault();
    if (actualCash === '') return;
    if (!window.confirm('Close current register shift and generate final Z-Report?')) return;
    try {
      const res = await api.post('/shifts/close', {
        actualCountedCash: parseFloat(actualCash),
        notes: closingNotes.trim()
      });
      setLastClosedReport(res.data.data);
      setOwnerContacts(res.data.ownerContacts || {});
      setCurrentShift(null);
      setActualCash('');
      setClosingNotes('');
      fetchShiftData();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to close shift.');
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
      setTimeout(() => { setStatusMessage(''); setShowSettingsModal(false); }, 1200);
    } catch (err) {
      setStatusMessage(err.response?.data?.message || 'Failed to save settings.');
    }
  };

  const formatZReportText = (rep) => {
    return [
      `*Z-REPORT (Shift #${rep.id}) — ${settings.restaurant_name || 'Yummy Bites'}*`,
      `Opened: ${toISTFull(rep.opened_at)} (${rep.opened_by})`,
      `Closed: ${toISTFull(rep.closed_at)} (${rep.closed_by})`,
      `Opening Float: ₹${rep.opening_float}`,
      `Cash Sales: ₹${rep.cash_sales}`,
      `Online / UPI Sales: ₹${rep.online_sales}`,
      `Card Sales: ₹${rep.card_sales}`,
      `Total Discounts: ₹${rep.total_discounts}`,
      `Petty Cash Payouts: -₹${rep.total_payouts}`,
      `Expected Drawer Cash: ₹${rep.expected_cash}`,
      `Actual Counted Cash: ₹${rep.actual_counted_cash}`,
      `Variance: ${rep.variance >= 0 ? '+' : ''}₹${rep.variance}`,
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

  const liveVariance = currentShift && actualCash !== ''
    ? parseFloat(((parseFloat(actualCash) || 0) - (currentShift.expectedCash || 0)).toFixed(2))
    : null;

  return (
    <div className="p-4 sm:p-6 lg:p-8 min-h-screen bg-[#0a0a0a] text-gray-200 space-y-6">
      {/* Header */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap justify-between items-start gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-serif font-black bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-600 bg-clip-text text-transparent tracking-tight">
            Cash Register & Z-Report
          </h1>
          <p className="text-gray-500 text-xs mt-1 uppercase tracking-widest">
            Day-End Drawer Reconciliation, Petty Cash Payouts & Owner Alerts
          </p>
        </div>
        <button
          onClick={() => setShowSettingsModal(true)}
          className="flex items-center gap-2 bg-[#141414] border border-amber-500/30 hover:bg-amber-500/10 text-amber-400 font-bold px-4 py-2.5 rounded-xl text-xs uppercase tracking-wider cursor-pointer transition-all"
        >
          <Settings size={15} /> Store Settings & My PIN
        </button>
      </motion.div>

      {/* Just-Closed Z-Report Summary */}
      {lastClosedReport && (
        <div className="bg-[#0f0f0f] border-2 border-green-500/30 rounded-2xl p-6 space-y-4">
          <div className="flex justify-between items-center flex-wrap gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 size={22} className="text-green-400" />
              <div>
                <h2 className="text-lg font-serif font-black text-white">Z-Report Generated (Shift #{lastClosedReport.id})</h2>
                <p className="text-xs text-gray-400">Closed at {toISTFull(lastClosedReport.closed_at)} by {lastClosedReport.closed_by}</p>
              </div>
            </div>
            <div className="flex gap-2 flex-wrap">
              <button
                onClick={() => sendZReportWhatsApp(lastClosedReport)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-green-600 hover:bg-green-500 text-black font-black text-xs uppercase tracking-wider cursor-pointer"
              >
                <MessageCircle size={14} /> WhatsApp Owner
              </button>
              <button
                onClick={() => sendZReportEmail(lastClosedReport)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-500/20 border border-blue-500/30 text-blue-300 font-bold text-xs uppercase tracking-wider cursor-pointer"
              >
                <Mail size={14} /> Email Owner
              </button>
              <button
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-gray-300 font-bold text-xs uppercase tracking-wider cursor-pointer"
              >
                <Printer size={14} /> Print
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="bg-[#141414] rounded-xl p-3 border border-white/5">
              <span className="text-gray-500 block">Expected Cash</span>
              <span className="text-base font-black text-white">₹{lastClosedReport.expected_cash}</span>
            </div>
            <div className="bg-[#141414] rounded-xl p-3 border border-white/5">
              <span className="text-gray-500 block">Actual Counted</span>
              <span className="text-base font-black text-amber-400">₹{lastClosedReport.actual_counted_cash}</span>
            </div>
            <div className="bg-[#141414] rounded-xl p-3 border border-white/5">
              <span className="text-gray-500 block">Variance</span>
              <span className={`text-base font-black ${lastClosedReport.variance === 0 ? 'text-green-400' : 'text-red-400'}`}>
                {lastClosedReport.variance >= 0 ? '+' : ''}₹{lastClosedReport.variance}
              </span>
            </div>
            <div className="bg-[#141414] rounded-xl p-3 border border-white/5">
              <span className="text-gray-500 block">Digital + Card</span>
              <span className="text-base font-black text-blue-400">₹{(lastClosedReport.online_sales || 0) + (lastClosedReport.card_sales || 0)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Active Shift or Open Shift Card */}
      {!loading && !currentShift ? (
        <div className="bg-[#0f0f0f] border border-white/10 rounded-2xl p-8 max-w-md">
          <div className="flex items-center gap-2.5 mb-3">
            <Wallet size={22} className="text-amber-500" />
            <h2 className="text-lg font-serif font-black text-white">Open New Register Shift</h2>
          </div>
          <p className="text-xs text-gray-400 mb-5">
            Enter your starting cash drawer float to begin tracking cash sales, petty expenses, and day-end reconciliation.
          </p>
          <form onSubmit={handleOpenShift} className="space-y-4">
            <div>
              <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1.5">Opening Cash Float (₹)</label>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={openingFloat}
                onChange={e => setOpeningFloat(e.target.value)}
                className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-4 py-3 text-base font-bold text-amber-400 outline-none focus:border-amber-500/50"
              />
            </div>
            <button
              type="submit"
              className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black text-xs uppercase tracking-wider cursor-pointer flex items-center justify-center gap-2"
            >
              <PlusCircle size={15} /> Start Register Shift
            </button>
          </form>
        </div>
      ) : currentShift && (
        <div className="space-y-6">
          {/* Live Metrics */}
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
            {[
              { label: 'Opening Float', val: `₹${currentShift.opening_float}`, cls: 'text-gray-200' },
              { label: 'Cash Sales', val: `₹${currentShift.cashSales}`, cls: 'text-green-400' },
              { label: 'Online / UPI', val: `₹${currentShift.onlineSales}`, cls: 'text-blue-400' },
              { label: 'Card Sales', val: `₹${currentShift.cardSales}`, cls: 'text-purple-400' },
              { label: 'Discounts', val: `₹${currentShift.totalDiscounts}`, cls: 'text-orange-400' },
              { label: 'Cash Payouts', val: `-₹${currentShift.totalPayouts}`, cls: 'text-red-400' },
              { label: 'Expected Cash', val: `₹${currentShift.expectedCash}`, cls: 'text-amber-400' },
            ].map(card => (
              <div key={card.label} className="bg-[#0f0f0f] border border-white/10 rounded-2xl p-4">
                <p className="text-[10px] text-gray-500 uppercase tracking-widest font-bold mb-1">{card.label}</p>
                <p className={`text-xl font-black ${card.cls}`}>{card.val}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Petty Cash Payouts */}
            <div className="bg-[#0f0f0f] border border-white/10 rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <MinusCircle size={18} className="text-red-400" />
                <h3 className="text-base font-serif font-black text-white">Cash Payouts / Petty Expenses</h3>
              </div>
              <form onSubmit={handleAddPayout} className="flex flex-wrap gap-2">
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={payoutAmount}
                  onChange={e => setPayoutAmount(e.target.value)}
                  placeholder="Amount ₹"
                  className="w-28 bg-[#181818] border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                />
                <input
                  type="text"
                  required
                  value={payoutReason}
                  onChange={e => setPayoutReason(e.target.value)}
                  placeholder="Reason (e.g. Milk, Ice, Delivery tip)"
                  className="flex-1 min-w-[160px] bg-[#181818] border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 font-bold text-xs uppercase cursor-pointer"
                >
                  Record Payout
                </button>
              </form>

              <div className="space-y-2 max-h-48 overflow-y-auto">
                {(currentShift.payouts || []).length === 0 ? (
                  <p className="text-xs text-gray-600 italic py-4 text-center">No cash payouts recorded this shift.</p>
                ) : (
                  currentShift.payouts.map(p => (
                    <div key={p.id} className="flex justify-between items-center bg-[#141414] border border-white/5 rounded-xl px-3.5 py-2.5 text-xs">
                      <div>
                        <p className="font-bold text-gray-200">{p.reason}</p>
                        <p className="text-[10px] text-gray-500">{p.recorded_by} · {toISTFull(p.created_at)}</p>
                      </div>
                      <span className="font-black text-red-400">-₹{p.amount}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Close Shift & Count Cash */}
            <div className="bg-[#0f0f0f] border border-amber-500/20 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Lock size={18} className="text-amber-400" />
                  <h3 className="text-base font-serif font-black text-white">Close Day / Generate Z-Report</h3>
                </div>
                <span className="text-[11px] text-gray-500">Opened {toISTFull(currentShift.opened_at)}</span>
              </div>

              <form onSubmit={handleCloseShift} className="space-y-4">
                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                    Actual Counted Cash in Drawer (₹) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={actualCash}
                    onChange={e => setActualCash(e.target.value)}
                    placeholder={`Expected: ₹${currentShift.expectedCash}`}
                    className="w-full bg-[#181818] border border-white/10 rounded-xl px-4 py-3 text-lg font-black text-amber-400 outline-none focus:border-amber-500/50"
                  />
                </div>

                {liveVariance !== null && (
                  <div className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-between ${
                    liveVariance === 0
                      ? 'bg-green-500/10 border-green-500/30 text-green-400'
                      : 'bg-red-500/10 border-red-500/30 text-red-300'
                  }`}>
                    <span className="flex items-center gap-1.5">
                      {liveVariance !== 0 && <AlertTriangle size={14} />}
                      Drawer Variance ({liveVariance === 0 ? 'Exact Match' : liveVariance > 0 ? 'Cash Over' : 'Cash Short'})
                    </span>
                    <span>{liveVariance >= 0 ? '+' : ''}₹{liveVariance}</span>
                  </div>
                )}

                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1.5">Closing Notes</label>
                  <input
                    type="text"
                    value={closingNotes}
                    onChange={e => setClosingNotes(e.target.value)}
                    placeholder="Optional discrepancy or handover notes..."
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
        <div className="px-6 py-4 border-b border-white/5 flex items-center gap-2">
          <History size={16} className="text-amber-500" />
          <h3 className="text-sm font-black uppercase tracking-widest text-gray-200">Past Shift Closings (Z-Reports)</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/5 text-gray-500 uppercase tracking-wider">
                <th className="px-5 py-3">Shift</th>
                <th className="px-5 py-3">Closed At</th>
                <th className="px-5 py-3">Cash Sales</th>
                <th className="px-5 py-3">Digital / Card</th>
                <th className="px-5 py-3">Payouts</th>
                <th className="px-5 py-3">Expected</th>
                <th className="px-5 py-3">Counted</th>
                <th className="px-5 py-3">Variance</th>
                <th className="px-5 py-3 text-right">Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-8 text-center text-gray-600 italic">No closed shifts yet.</td>
                </tr>
              ) : (
                history.map(rep => (
                  <tr key={rep.id} className="hover:bg-white/[0.02]">
                    <td className="px-5 py-3 font-bold text-gray-200">#{rep.id}</td>
                    <td className="px-5 py-3 text-gray-400">{toISTFull(rep.closed_at)}</td>
                    <td className="px-5 py-3 text-green-400 font-bold">₹{rep.cash_sales}</td>
                    <td className="px-5 py-3 text-blue-400 font-bold">₹{(rep.online_sales || 0) + (rep.card_sales || 0)}</td>
                    <td className="px-5 py-3 text-red-400">-₹{rep.total_payouts}</td>
                    <td className="px-5 py-3 text-gray-300">₹{rep.expected_cash}</td>
                    <td className="px-5 py-3 text-amber-400 font-bold">₹{rep.actual_counted_cash}</td>
                    <td className={`px-5 py-3 font-black ${rep.variance === 0 ? 'text-green-400' : 'text-red-400'}`}>
                      {rep.variance >= 0 ? '+' : ''}₹{rep.variance}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        onClick={() => sendZReportWhatsApp(rep)}
                        className="px-2.5 py-1 rounded-lg bg-green-500/10 text-green-400 border border-green-500/20 hover:bg-green-500/20 cursor-pointer inline-flex items-center gap-1"
                      >
                        <MessageCircle size={11} /> WA
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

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
              <div className="grid grid-cols-2 gap-3">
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
    </div>
  );
};

export default ShiftClosingPage;
