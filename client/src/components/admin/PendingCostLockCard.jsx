import { useState, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import { Lock, AlertTriangle, CheckCircle2, Save, ExternalLink, Search, Loader2 } from 'lucide-react';

const PendingCostLockCard = ({
  costPriceStatus = null,
  onUnlocked,
  title = 'Revenue & Profit Reports Locked',
  description = 'Cost price is optional while creating menu items, so you can build your menu freely. To view accurate revenue, margin, and net profit reports, first add the cost price of the pending menu items below.',
  compact = false
}) => {
  const [items, setItems] = useState(costPriceStatus?.pendingItems || []);
  const [pendingCount, setPendingCount] = useState(costPriceStatus?.pendingCount || 0);
  const [draftCosts, setDraftCosts] = useState({});
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const fetchPending = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get('/menu/pending-costs');
      const d = res.data?.data || {};
      setItems(d.pendingItems || []);
      setPendingCount(Number(d.pendingCount || 0));
      if (d.reportsUnlocked) {
        onUnlocked?.(d);
      }
    } catch (err) {
      console.error('Failed to fetch pending cost items:', err);
    } finally {
      setLoading(false);
    }
  }, [onUnlocked]);

  useEffect(() => {
    if (Array.isArray(costPriceStatus?.pendingItems)) {
      setItems(costPriceStatus.pendingItems);
      setPendingCount(Number(costPriceStatus.pendingCount || costPriceStatus.pendingItems.length));
    } else {
      fetchPending();
    }
  }, [costPriceStatus, fetchPending]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.name.toLowerCase().includes(q) ||
        (it.category && it.category.toLowerCase().includes(q))
    );
  }, [items, search]);

  const validUpdates = useMemo(() => {
    return Object.entries(draftCosts)
      .map(([id, raw]) => ({ id: parseInt(id, 10), cost_price: Number(raw) }))
      .filter((u) => u.id && Number.isFinite(u.cost_price) && u.cost_price > 0);
  }, [draftCosts]);

  const handleSave = async () => {
    if (validUpdates.length === 0) return;
    setErrorMsg('');
    setSuccessMsg('');
    setSaving(true);
    try {
      const res = await api.patch('/menu/cost-prices', { updates: validUpdates });
      const d = res.data?.data || {};
      setDraftCosts({});
      setItems(d.pendingItems || []);
      setPendingCount(Number(d.pendingCount || 0));
      window.dispatchEvent(new CustomEvent('costStatusUpdated', { detail: d }));
      setSuccessMsg(res.data?.message || 'Cost prices saved.');
      if (d.reportsUnlocked) {
        onUnlocked?.(d);
      } else {
        onUnlocked?.(d);
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Failed to save cost prices.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-[#0f0f0f] border border-amber-500/25 rounded-3xl p-5 sm:p-7 shadow-[0_0_40px_rgba(245,158,11,0.06)] space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center shrink-0">
            <Lock size={20} className="text-amber-400" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg sm:text-xl font-serif font-black text-white">{title}</h2>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase bg-amber-500/15 text-amber-300 border border-amber-500/30">
                {pendingCount} Pending Item{pendingCount === 1 ? '' : 's'}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-gray-400 mt-1.5 leading-relaxed max-w-2xl">
              {description}
            </p>
          </div>
        </div>

        <Link
          to="/admin/menu?filter=missing_cost"
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-gray-200 shrink-0 transition-all"
        >
          <ExternalLink size={13} className="text-amber-400" />
          Open in Menu
        </Link>
      </div>

      {!compact && (
        <div className="border border-white/10 rounded-2xl bg-[#131313] overflow-hidden">
          <div className="px-4 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-3 bg-[#171717]">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
              <AlertTriangle size={14} className="text-amber-400" />
              <span>Pending Dishes Requiring Cost Price ({items.length})</span>
            </div>
            <div className="relative">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input
                type="text"
                placeholder="Search pending dishes..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="bg-[#0e0e0e] border border-white/10 rounded-xl pl-8 pr-3 py-1.5 text-xs text-gray-200 outline-none focus:border-amber-500/50 w-52"
              />
            </div>
          </div>

          {loading ? (
            <div className="py-10 text-center text-xs text-gray-500 flex items-center justify-center gap-2">
              <Loader2 size={15} className="animate-spin text-amber-400" /> Loading pending items...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-8 text-center text-xs text-gray-500">
              {items.length === 0 ? 'All menu items have valid cost prices.' : 'No pending dishes match your search.'}
            </div>
          ) : (
            <div className="max-h-80 overflow-y-auto divide-y divide-white/5">
              {filteredItems.map((item) => (
                <div
                  key={item.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.02]"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-gray-100 truncate">{item.name}</p>
                    <p className="text-[11px] text-gray-500">
                      {item.category} · Sell Price:{' '}
                      <span className="text-amber-400 font-mono font-bold">₹{item.price}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-gray-500 uppercase font-bold">Cost (₹):</span>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      placeholder="Enter cost"
                      value={draftCosts[item.id] ?? ''}
                      onChange={(e) =>
                        setDraftCosts((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      className="w-28 bg-[#0b0b0b] border border-amber-500/30 focus:border-amber-400 rounded-xl px-3 py-1.5 text-sm font-mono font-bold text-amber-300 outline-none placeholder:text-gray-600"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="px-4 py-3.5 border-t border-white/10 bg-[#151515] flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-gray-400">
              {validUpdates.length > 0 ? (
                <span className="text-emerald-400 font-bold">
                  {validUpdates.length} of {items.length} pending item(s) ready to save
                </span>
              ) : (
                <span>Enter cost prices above (&gt; ₹0) and save to unlock reports.</span>
              )}
            </div>
            <button
              type="button"
              disabled={saving || validUpdates.length === 0}
              onClick={handleSave}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-black font-black text-xs uppercase tracking-wider transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Save size={14} />
              {saving
                ? 'Saving...'
                : validUpdates.length === items.length && items.length > 0
                  ? 'Save All & Unlock Reports'
                  : `Save Entered (${validUpdates.length})`}
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="bg-red-500/10 border border-red-500/25 text-red-400 text-xs rounded-xl px-4 py-2.5">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs rounded-xl px-4 py-2.5 flex items-center gap-2">
          <CheckCircle2 size={14} /> {successMsg}
        </div>
      )}
    </div>
  );
};

export default PendingCostLockCard;
