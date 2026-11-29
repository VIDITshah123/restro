import { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  Percent, Plus, Trash2, Save, CheckCircle2, AlertCircle,
  Power, Receipt, Sparkles, Loader2
} from 'lucide-react';
import api from '../../api';
import { computeTaxesAndCharges, DEFAULT_CHARGES } from '../../utils/taxConfig';

const SCOPE_OPTIONS = [
  { value: 'all', label: 'All Order Types' },
  { value: 'dine_in', label: 'Dine-In Only' },
  { value: 'takeaway', label: 'Takeaway Only' },
  { value: 'delivery', label: 'Delivery Only' }
];

const TaxSettingsPage = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [taxesEnabled, setTaxesEnabled] = useState(true);
  const [charges, setCharges] = useState(DEFAULT_CHARGES);
  const [restaurantName, setRestaurantName] = useState('Yummy Bites');
  const [gstin, setGstin] = useState('');
  const [previewChannel, setPreviewChannel] = useState('dine_in');
  const [previewSubtotal, setPreviewSubtotal] = useState(1000);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  useEffect(() => {
    const loadSettings = async () => {
      setLoading(true);
      try {
        const res = await api.get('/settings');
        const data = res.data?.data || {};
        setTaxesEnabled(data.taxesEnabled !== false);
        setCharges(Array.isArray(data.charges) ? data.charges : DEFAULT_CHARGES);
        setRestaurantName(data.restaurant_name || 'Yummy Bites');
        setGstin(data.gstin ?? '');
      } catch (err) {
        setFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to load billing tax settings.' });
      } finally {
        setLoading(false);
      }
    };
    loadSettings();
  }, []);

  const addCharge = () => {
    setCharges(prev => [
      ...prev,
      {
        id: `charge_${Date.now()}`,
        name: 'Custom Charge',
        type: 'percent',
        rate: 5,
        enabled: true,
        applyTo: 'all'
      }
    ]);
  };

  const updateCharge = (idx, field, val) => {
    setCharges(prev => prev.map((c, i) => (i === idx ? { ...c, [field]: val } : c)));
  };

  const removeCharge = (idx) => {
    setCharges(prev => prev.filter((_, i) => i !== idx));
  };

  const applyPreset = (preset) => {
    setFeedback({ type: '', text: '' });
    if (preset === 'standard') {
      setTaxesEnabled(true);
      setCharges([
        { id: 'cgst', name: 'CGST', type: 'percent', rate: 2.5, enabled: true, applyTo: 'all' },
        { id: 'sgst', name: 'SGST', type: 'percent', rate: 2.5, enabled: true, applyTo: 'all' },
        { id: 'service_charge', name: 'Service Charge', type: 'fixed', rate: 10, enabled: true, applyTo: 'dine_in' }
      ]);
    } else if (preset === 'gst18') {
      setTaxesEnabled(true);
      setCharges([
        { id: 'cgst', name: 'CGST', type: 'percent', rate: 9, enabled: true, applyTo: 'all' },
        { id: 'sgst', name: 'SGST', type: 'percent', rate: 9, enabled: true, applyTo: 'all' }
      ]);
    } else if (preset === 'zero') {
      setTaxesEnabled(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    setSaving(true);
    try {
      const cleanCharges = charges.map(c => ({
        ...c,
        name: String(c.name || '').trim(),
        rate: Math.max(0, parseFloat(c.rate) || 0)
      }));
      const res = await api.put('/settings', {
        taxesEnabled,
        charges: cleanCharges,
        restaurant_name: restaurantName.trim() || 'Yummy Bites',
        gstin: gstin.trim()
      });
      if (res.data?.data) {
        setTaxesEnabled(res.data.data.taxesEnabled !== false);
        setCharges(res.data.data.charges || cleanCharges);
      }
      setFeedback({ type: 'success', text: 'Billing tax & charge rules saved and synced to all counters & QR menus!' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to save tax configuration.' });
    } finally {
      setSaving(false);
    }
  };

  const previewResult = useMemo(() => {
    const cleanNum = Math.max(0, parseFloat(previewSubtotal) || 0);
    return computeTaxesAndCharges(cleanNum, previewChannel, { taxesEnabled, charges });
  }, [previewSubtotal, previewChannel, taxesEnabled, charges]);

  if (loading) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 min-h-screen bg-[#0a0a0a] flex items-center justify-center text-gray-400">
        <Loader2 size={28} className="animate-spin text-amber-500" />
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 min-h-screen bg-[#0a0a0a] text-gray-200">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
        >
          <div>
            <h1 className="text-2xl sm:text-3xl font-serif font-black text-white flex items-center gap-2.5">
              <Percent className="text-amber-500 shrink-0" size={26} />
              Billing Taxes & Service Charges
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 mt-1">
              Control whether taxes apply, set custom percentages or fixed ₹ fees, and scope rules by Dine-In, Takeaway, or Delivery.
            </p>
          </div>

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="w-full sm:w-auto px-6 py-3 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(245,158,11,0.25)] hover:shadow-[0_0_25px_rgba(245,158,11,0.4)] transition-all disabled:opacity-60 cursor-pointer shrink-0"
          >
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            Save Billing Rules
          </button>
        </motion.div>

        {feedback.text && (
          <div className={`flex items-center gap-2.5 px-4 py-3 rounded-xl text-xs font-semibold border ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-400'
          }`}>
            {feedback.type === 'success' ? <CheckCircle2 size={16} className="shrink-0" /> : <AlertCircle size={16} className="shrink-0" />}
            <span>{feedback.text}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 8 cols: Master Toggle + Rules Builder + Presets */}
          <div className="lg:col-span-8 space-y-5">
            {/* Master Toggle Card */}
            <div className={`rounded-2xl border p-5 transition-all ${
              taxesEnabled
                ? 'bg-[#111111] border-amber-500/30'
                : 'bg-[#111111] border-white/10'
            }`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    taxesEnabled ? 'bg-amber-500/20 text-amber-400' : 'bg-white/5 text-gray-500'
                  }`}>
                    <Power size={20} />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-white">
                      Charge Taxes & Extra Fees on Bills
                    </h2>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {taxesEnabled
                        ? 'Active rules below are automatically added to thermal invoices, online bills, and customer running totals.'
                        : 'Zero-Tax Mode active — customers pay exact menu subtotal minus discounts with no extra tax or fee lines.'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setTaxesEnabled(v => !v)}
                  className={`px-4 py-2 rounded-xl font-black text-xs uppercase tracking-wider border transition-all cursor-pointer shrink-0 self-start sm:self-center ${
                    taxesEnabled
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'bg-red-500/10 border-red-500/30 text-red-400'
                  }`}
                >
                  {taxesEnabled ? 'Taxes Enabled (ON)' : 'Taxes Disabled (OFF)'}
                </button>
              </div>

              {/* Quick Presets */}
              <div className="mt-4 pt-4 border-t border-white/5 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1 mr-1">
                  <Sparkles size={12} className="text-amber-500" /> Quick Presets:
                </span>
                <button
                  type="button"
                  onClick={() => applyPreset('standard')}
                  className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-300 cursor-pointer"
                >
                  5% GST (2.5%+2.5%) + ₹10 Dine-In
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('gst18')}
                  className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-300 cursor-pointer"
                >
                  18% AC GST (9% + 9%)
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('zero')}
                  className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-300 cursor-pointer"
                >
                  Zero Tax (No Extra Charges)
                </button>
              </div>
            </div>

            {/* Individual Rules List */}
            <div className={`bg-[#111111] border border-white/10 rounded-2xl p-5 space-y-4 ${!taxesEnabled ? 'opacity-60' : ''}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-black uppercase tracking-wider text-gray-200">
                    Configured Taxes & Charges ({charges.length})
                  </h2>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Configure percentage GST, service charges, packaging fees, or delivery charges.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addCharge}
                  className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus size={14} /> Add Tax / Charge
                </button>
              </div>

              {charges.length === 0 ? (
                <div className="py-10 text-center border border-dashed border-white/10 rounded-xl text-xs text-gray-500">
                  No taxes or charges defined. Click &quot;Add Tax / Charge&quot; above to add one.
                </div>
              ) : (
                <div className="space-y-3">
                  {charges.map((ch, idx) => (
                    <div
                      key={ch.id || idx}
                      className={`p-4 rounded-xl border transition-all space-y-3 ${
                        ch.enabled ? 'bg-[#171717] border-white/10' : 'bg-[#0d0d0d] border-white/5 opacity-60'
                      }`}
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                        {/* Name */}
                        <div className="sm:col-span-4">
                          <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                            Tax / Charge Name
                          </label>
                          <input
                            type="text"
                            required
                            value={ch.name}
                            onChange={e => updateCharge(idx, 'name', e.target.value)}
                            placeholder="e.g. CGST, Packaging Fee"
                            className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-amber-500/50"
                          />
                        </div>

                        {/* Type */}
                        <div className="sm:col-span-3">
                          <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                            Charge Mode
                          </label>
                          <select
                            value={ch.type}
                            onChange={e => updateCharge(idx, 'type', e.target.value)}
                            className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-amber-500/50"
                          >
                            <option value="percent">Percentage (%)</option>
                            <option value="fixed">Fixed Amount (₹)</option>
                          </select>
                        </div>

                        {/* Rate */}
                        <div className="sm:col-span-2">
                          <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                            {ch.type === 'percent' ? 'Rate (%)' : 'Amount (₹)'}
                          </label>
                          <input
                            type="number"
                            min="0"
                            max={ch.type === 'percent' ? 100 : undefined}
                            step="any"
                            required
                            value={ch.rate}
                            onChange={e => updateCharge(idx, 'rate', e.target.value)}
                            className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs text-amber-400 font-mono font-bold outline-none focus:border-amber-500/50"
                          />
                        </div>

                        {/* Scope */}
                        <div className="sm:col-span-3">
                          <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                            Applies To
                          </label>
                          <select
                            value={ch.applyTo || 'all'}
                            onChange={e => updateCharge(idx, 'applyTo', e.target.value)}
                            className="w-full bg-[#0a0a0a] border border-white/10 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-amber-500/50"
                          >
                            {SCOPE_OPTIONS.map(opt => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-white/5">
                        <label className="flex items-center gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={Boolean(ch.enabled)}
                            onChange={e => updateCharge(idx, 'enabled', e.target.checked)}
                            className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
                          />
                          <span className="text-xs font-semibold text-gray-300">
                            {ch.enabled ? 'Active on Bills' : 'Paused / Inactive'}
                          </span>
                        </label>

                        <button
                          type="button"
                          onClick={() => removeCharge(idx)}
                          className="text-xs text-red-400/80 hover:text-red-400 flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 size={13} /> Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Invoice Header Identity (Restaurant Name & GSTIN) */}
            <div className="bg-[#111111] border border-white/10 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                  Restaurant Name (On Invoice & Digital Bill)
                </label>
                <input
                  type="text"
                  value={restaurantName}
                  onChange={e => setRestaurantName(e.target.value)}
                  className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-amber-500/50"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                  GSTIN (Leave Blank to Hide on Receipt)
                </label>
                <input
                  type="text"
                  value={gstin}
                  onChange={e => setGstin(e.target.value.toUpperCase())}
                  placeholder="e.g. 27AAAAA1111A1Z1"
                  className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono outline-none focus:border-amber-500/50"
                />
              </div>
            </div>
          </div>

          {/* Right 4 cols: Live Interactive Sample Bill Preview */}
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-[#111111] border border-amber-500/20 rounded-2xl p-5 space-y-4 lg:sticky lg:top-6">
              <div className="flex items-center justify-between border-b border-white/5 pb-3">
                <h3 className="font-serif font-bold text-white flex items-center gap-2 text-base">
                  <Receipt size={16} className="text-amber-500" />
                  Live Bill Calculator Preview
                </h3>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'dine_in', label: 'Dine-In' },
                  { id: 'takeaway', label: 'Takeaway' },
                  { id: 'delivery', label: 'Delivery' }
                ].map(ch => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setPreviewChannel(ch.id)}
                    className={`py-2 rounded-lg text-[11px] font-bold uppercase tracking-wider border transition-all cursor-pointer ${
                      previewChannel === ch.id
                        ? 'bg-amber-500 text-black border-amber-500'
                        : 'bg-[#0a0a0a] border-white/10 text-gray-400 hover:text-white'
                    }`}
                  >
                    {ch.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                  Sample Taxable Net Subtotal (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  value={previewSubtotal}
                  onChange={e => setPreviewSubtotal(e.target.value)}
                  className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3.5 py-2 text-sm font-mono font-bold text-white outline-none focus:border-amber-500/50"
                />
              </div>

              <div className="bg-[#0a0a0a] border border-white/10 rounded-xl p-4 space-y-2 text-xs">
                <div className="text-center border-b border-dashed border-white/10 pb-2 mb-2">
                  <p className="font-serif font-bold text-sm text-white uppercase">{restaurantName || 'Yummy Bites'}</p>
                  {gstin && <p className="text-[10px] text-gray-500 font-mono">GSTIN: {gstin}</p>}
                </div>

                <div className="flex justify-between text-gray-300">
                  <span>Order Subtotal</span>
                  <span className="font-mono">₹{(parseFloat(previewSubtotal) || 0).toFixed(2)}</span>
                </div>

                {!taxesEnabled ? (
                  <p className="text-[11px] text-gray-500 italic py-1">Taxes & charges disabled</p>
                ) : previewResult.breakdown.length === 0 ? (
                  <p className="text-[11px] text-gray-500 italic py-1">No active charges apply to this channel</p>
                ) : (
                  previewResult.breakdown.map((b, idx) => (
                    <div key={idx} className="flex justify-between text-gray-400">
                      <span>
                        {b.name} ({b.type === 'percent' ? `${b.rate}%` : `Fixed ₹${b.rate}`})
                      </span>
                      <span className="font-mono">+₹{b.amount.toFixed(2)}</span>
                    </div>
                  ))
                )}

                <div className="border-t border-white/10 pt-2 mt-2 flex justify-between items-center text-sm font-black">
                  <span className="text-amber-400">GRAND TOTAL</span>
                  <span className="text-lg font-mono text-amber-400">₹{previewResult.grandTotal.toFixed(2)}</span>
                </div>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export default TaxSettingsPage;
