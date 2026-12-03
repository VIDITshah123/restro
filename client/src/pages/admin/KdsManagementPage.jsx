import { useState, useEffect, useMemo, useCallback } from 'react';
import { useOutletContext } from 'react-router-dom';
import api from '../../api';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Monitor, Plus, Edit2, Trash2, KeyRound, ExternalLink, Copy, Check,
  UtensilsCrossed, Search, XCircle, AlertCircle, Lock, Eye, EyeOff, ShieldCheck
} from 'lucide-react';
import AppDialog, { useDialog } from '../../components/AppDialog';

const COLOR_OPTIONS = [
  { key: 'amber', label: 'Amber', dot: 'bg-amber-400', border: 'border-amber-500/30', badge: 'bg-amber-500/10 text-amber-400 border-amber-500/25' },
  { key: 'cyan', label: 'Cyan', dot: 'bg-cyan-400', border: 'border-cyan-500/30', badge: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/25' },
  { key: 'emerald', label: 'Emerald', dot: 'bg-emerald-400', border: 'border-emerald-500/30', badge: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25' },
  { key: 'purple', label: 'Purple', dot: 'bg-purple-400', border: 'border-purple-500/30', badge: 'bg-purple-500/10 text-purple-400 border-purple-500/25' },
  { key: 'orange', label: 'Orange', dot: 'bg-orange-400', border: 'border-orange-500/30', badge: 'bg-orange-500/10 text-orange-400 border-orange-500/25' },
  { key: 'rose', label: 'Rose', dot: 'bg-rose-400', border: 'border-rose-500/30', badge: 'bg-rose-500/10 text-rose-400 border-rose-500/25' },
  { key: 'blue', label: 'Blue', dot: 'bg-blue-400', border: 'border-blue-500/30', badge: 'bg-blue-500/10 text-blue-400 border-blue-500/25' },
];

const getColorMeta = (key) => COLOR_OPTIONS.find(c => c.key === key) || COLOR_OPTIONS[0];

const KdsManagementPage = () => {
  const { license, refreshRestaurantSettings } = useOutletContext() || {};
  const maxKdsLimit = license?.limits?.maxKds ?? null;
  const [stations, setStations] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
  const [unlinkedStations, setUnlinkedStations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [copiedKey, setCopiedKey] = useState('');

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editingStation, setEditingStation] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    pin: '',
    color: 'amber',
    is_active: 1,
    dishIds: []
  });
  const [showPin, setShowPin] = useState(false);
  const [dishSearch, setDishSearch] = useState('');
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { showAlert, showConfirm, dialogState, closeDialog } = useDialog();

  const fetchKds = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get('/kds');
      setStations(res.data?.data || []);
      setMenuItems(res.data?.menuItems || []);
      setUnlinkedStations(res.data?.unlinkedStations || []);
    } catch (err) {
      console.error('Error fetching KDS stations:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchKds();
    const handleConfigUpdate = () => fetchKds();
    window.addEventListener('restaurantConfigUpdated', handleConfigUpdate);
    return () => window.removeEventListener('restaurantConfigUpdated', handleConfigUpdate);
  }, [fetchKds]);

  const copyUrl = async (key, path) => {
    const fullUrl = `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      await showAlert(`Copy this URL:\n${fullUrl}`, { title: 'KDS Link' });
    }
  };

  const openCreateModal = (presetName = '') => {
    setEditingStation(null);
    const presetDishIds = presetName
      ? menuItems.filter(m => m.effective_station === presetName).map(m => m.id)
      : [];
    setFormData({
      name: presetName,
      description: '',
      pin: '',
      color: 'amber',
      is_active: 1,
      dishIds: presetDishIds
    });
    setShowPin(false);
    setDishSearch('');
    setFormError('');
    setShowModal(true);
  };

  const openEditModal = (station) => {
    setEditingStation(station);
    setFormData({
      name: station.name,
      description: station.description || '',
      pin: '',
      color: station.color || 'amber',
      is_active: station.is_active !== undefined ? Number(station.is_active) : 1,
      dishIds: Array.isArray(station.dishIds) ? [...station.dishIds] : []
    });
    setShowPin(false);
    setDishSearch('');
    setFormError('');
    setShowModal(true);
  };

  const toggleDish = (dishId) => {
    setFormData(prev => {
      const exists = prev.dishIds.includes(dishId);
      return {
        ...prev,
        dishIds: exists ? prev.dishIds.filter(id => id !== dishId) : [...prev.dishIds, dishId]
      };
    });
  };

  const toggleCategoryDishes = (itemsInCat) => {
    const catIds = itemsInCat.map(i => i.id);
    const allSelected = catIds.every(id => formData.dishIds.includes(id));
    setFormData(prev => {
      if (allSelected) {
        return { ...prev, dishIds: prev.dishIds.filter(id => !catIds.includes(id)) };
      }
      const next = new Set([...prev.dishIds, ...catIds]);
      return { ...prev, dishIds: Array.from(next) };
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!formData.name.trim()) {
      return setFormError('KDS name is required.');
    }
    if (!editingStation && !/^\d{4,6}$/.test(formData.pin.trim())) {
      return setFormError('Please enter a 4 to 6 digit numeric PIN.');
    }
    if (editingStation && formData.pin.trim() && !/^\d{4,6}$/.test(formData.pin.trim())) {
      return setFormError('PIN must be 4 to 6 numeric digits.');
    }

    setIsSubmitting(true);
    try {
      const payload = {
        name: formData.name.trim(),
        description: formData.description.trim(),
        color: formData.color,
        is_active: formData.is_active,
        dishIds: formData.dishIds,
        ...(formData.pin.trim() ? { pin: formData.pin.trim() } : {})
      };

      if (editingStation) {
        await api.put(`/kds/${editingStation.id}`, payload);
        await showAlert(`KDS "${payload.name}" updated cleanly.`, { title: 'Updated' });
      } else {
        await api.post('/kds', payload);
        await showAlert(`KDS "${payload.name}" created cleanly.`, { title: 'Created' });
      }
      setShowModal(false);
      fetchKds();
      refreshRestaurantSettings?.();
    } catch (err) {
      setFormError(err.response?.data?.message || 'Failed to save KDS station.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (station) => {
    const confirmed = await showConfirm(
      `Delete KDS "${station.name}"? Assigned dishes will fall back to default station routing.`,
      { title: 'Delete KDS Display', danger: true, confirmLabel: 'Yes, Delete' }
    );
    if (!confirmed) return;

    try {
      await api.delete(`/kds/${station.id}`);
      await showAlert(`KDS "${station.name}" deleted.`, { title: 'Deleted' });
      fetchKds();
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to delete KDS.', { title: 'Error', danger: true });
    }
  };

  const groupedDishes = useMemo(() => {
    const q = dishSearch.trim().toLowerCase();
    const filtered = q
      ? menuItems.filter(m => m.name.toLowerCase().includes(q) || (m.category || '').toLowerCase().includes(q))
      : menuItems;
    const map = new Map();
    for (const item of filtered) {
      const cat = item.category || 'Uncategorized';
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat).push(item);
    }
    return Array.from(map.entries());
  }, [menuItems, dishSearch]);

  return (
    <div className="p-4 sm:p-6 lg:p-8 min-h-screen bg-[#0a0a0a] text-gray-200">
      {/* Header */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col sm:flex-row sm:justify-between sm:items-start mb-6 gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-amber-500 to-amber-700 flex items-center justify-center shadow-[0_0_15px_rgba(245,158,11,0.3)] shrink-0">
            <Monitor size={20} className="text-black" strokeWidth={2.5} />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-serif font-black bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-600 bg-clip-text text-transparent tracking-tight">
              KDS Displays & PIN Access
            </h1>
            <p className="text-gray-500 text-xs uppercase tracking-widest mt-0.5">
              Create Kitchen Stations, Route Dishes &amp; Set PIN Security
              {maxKdsLimit !== null && (
                <span className={`ml-2 font-bold ${stations.length >= maxKdsLimit ? 'text-red-400' : 'text-violet-300'}`}>
                  · Limit: {stations.length}/{maxKdsLimit}
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => copyUrl('portal', '/kds/pin')}
            className="flex items-center gap-1.5 bg-[#141414] hover:bg-white/5 text-gray-300 border border-white/10 px-3.5 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-all cursor-pointer"
          >
            {copiedKey === 'portal' ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
            {copiedKey === 'portal' ? 'Copied /kds/pin' : 'Copy /kds/pin'}
          </button>
          <a
            href="/kds/pin"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 px-3.5 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-all"
          >
            <KeyRound size={14} /> Open KDS PIN Gate
          </a>
          <button
            type="button"
            disabled={maxKdsLimit !== null && stations.length >= maxKdsLimit}
            title={maxKdsLimit !== null && stations.length >= maxKdsLimit ? `KDS limit reached (${stations.length}/${maxKdsLimit})` : 'Create KDS Display'}
            onClick={() => openCreateModal()}
            className="flex items-center gap-2 bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-black px-4 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider transition-all shadow-[0_0_20px_rgba(245,158,11,0.25)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Plus size={16} strokeWidth={2.5} /> {maxKdsLimit !== null && stations.length >= maxKdsLimit ? `Limit (${stations.length}/${maxKdsLimit})` : 'Create KDS'}
          </button>
        </div>
      </motion.div>

      {/* Info Banner */}
      <div className="bg-[#0f0f0f] border border-white/5 rounded-2xl p-4 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <ShieldCheck size={18} className="text-emerald-400 shrink-0 mt-0.5" />
          <div className="text-xs text-gray-400 leading-relaxed">
            <strong className="text-gray-200">How PIN-Secured KDS Works:</strong> Kitchen staff open{' '}
            <code className="px-1.5 py-0.5 rounded bg-white/5 text-amber-400">/kds/pin</code>, enter that station&apos;s unique PIN, and are automatically redirected to their dedicated board{' '}
            <code className="px-1.5 py-0.5 rounded bg-white/5 text-cyan-300">/kds/&lt;kds-name&gt;</code> showing only their assigned dishes.
          </div>
        </div>
      </div>

      {/* Unlinked Legacy Stations Banner */}
      {unlinkedStations.length > 0 && (
        <div className="bg-amber-500/5 border border-amber-500/20 rounded-2xl p-4 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-amber-400 uppercase tracking-wider mb-2">
              Existing Dish Stations Without a PIN-Protected KDS:
            </p>
            <div className="flex flex-wrap gap-2">
              {unlinkedStations.map(stName => (
                <button
                  key={stName}
                  onClick={() => openCreateModal(stName)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-xs font-bold cursor-pointer transition-colors"
                >
                  <Plus size={12} /> Setup &quot;{stName}&quot; KDS
                </button>
              ))}
            </div>
          </div>
          {stations.length > 0 && (
            <button
              onClick={async () => {
                const confirmed = await showConfirm(
                  `Move dishes from unlinked stations (${unlinkedStations.join(', ')}) back to default KDS routing?`,
                  { title: 'Reset Unlinked Stations', confirmLabel: 'Move Dishes' }
                );
                if (!confirmed) return;
                try {
                  await api.post('/kds/reset-legacy-stations');
                  fetchKds();
                } catch (err) {
                  await showAlert(err.response?.data?.message || 'Failed to reset unlinked stations.', { title: 'Error', danger: true });
                }
              }}
              className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-gray-300 shrink-0 cursor-pointer transition-colors"
            >
              Reset Unlinked Dishes
            </button>
          )}
        </div>
      )}

      {/* KDS Cards Grid */}
      {loading ? (
        <div className="py-16 text-center text-gray-500 text-sm">Loading KDS stations...</div>
      ) : stations.length === 0 ? (
        <div className="py-16 text-center bg-[#0f0f0f] border border-white/5 rounded-2xl px-4">
          <Monitor size={42} className="mx-auto mb-3 text-gray-700" />
          <p className="text-gray-300 font-bold">No KDS Displays Configured Yet</p>
          <p className="text-xs text-gray-500 mt-1 max-w-md mx-auto">
            Create separate KDS screens (e.g. Main Kitchen, Bar, Tandoor, Desserts), assign dishes to each, and protect them with their own PIN.
          </p>
          <button
            onClick={() => openCreateModal()}
            className="mt-4 inline-flex items-center gap-2 bg-amber-500 text-black font-black px-4 py-2.5 rounded-xl text-xs uppercase tracking-wider cursor-pointer"
          >
            <Plus size={15} /> Create First KDS
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {stations.map(st => {
            const cm = getColorMeta(st.color);
            const path = `/kds/${st.slug}`;
            return (
              <motion.div
                key={st.id}
                layout
                className={`bg-[#0f0f0f] border ${Number(st.is_active) === 0 ? 'border-red-500/20 opacity-75' : cm.border} rounded-2xl p-5 flex flex-col justify-between shadow-lg`}
              >
                <div>
                  <div className="flex justify-between items-start gap-2 mb-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${cm.dot}`} />
                        <h3 className="font-bold text-lg text-gray-100 truncate">{st.name}</h3>
                        {Number(st.is_active) === 0 && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 border border-red-500/25 font-bold uppercase">Inactive</span>
                        )}
                      </div>
                      <code className="text-[11px] text-gray-500 font-mono block mt-1 truncate">{path}</code>
                    </div>

                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase border shrink-0 flex items-center gap-1 ${cm.badge}`}>
                      <Lock size={10} /> PIN Set
                    </span>
                  </div>

                  {st.description && (
                    <p className="text-xs text-gray-400 mb-3 line-clamp-2">{st.description}</p>
                  )}

                  <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-white/5 text-center text-xs">
                    <div className="bg-white/5 rounded-xl p-2.5">
                      <span className="block text-amber-400 font-black font-mono text-base">{st.dishCount || 0}</span>
                      <span className="text-[10px] text-gray-500 uppercase font-bold">Assigned Dishes</span>
                    </div>
                    <div className="bg-white/5 rounded-xl p-2.5">
                      <span className="block text-emerald-400 font-black font-mono text-base">{st.activeKotCount || 0}</span>
                      <span className="text-[10px] text-gray-500 uppercase font-bold">Active KOTs</span>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap gap-2 mt-4 pt-3 border-t border-white/5">
                  <a
                    href={path}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/25 rounded-xl text-xs font-bold uppercase tracking-wider transition-colors"
                  >
                    <ExternalLink size={13} /> Open KDS
                  </a>
                  <button
                    onClick={() => copyUrl(`st-${st.id}`, path)}
                    className="p-2 bg-white/5 hover:bg-white/10 text-gray-400 hover:text-gray-200 border border-white/10 rounded-xl transition-colors cursor-pointer"
                    title="Copy direct KDS URL"
                  >
                    {copiedKey === `st-${st.id}` ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                  </button>
                  <button
                    onClick={() => openEditModal(st)}
                    className="p-2 bg-white/5 hover:bg-white/10 text-gray-400 hover:text-gray-200 border border-white/10 rounded-xl transition-colors cursor-pointer"
                    title="Edit KDS, PIN & Dishes"
                  >
                    <Edit2 size={14} />
                  </button>
                  <button
                    onClick={() => handleDelete(st)}
                    className="p-2 bg-red-500/5 hover:bg-red-500/15 text-red-400/70 hover:text-red-400 border border-red-500/15 rounded-xl transition-colors cursor-pointer"
                    title="Delete KDS"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* ── CREATE / EDIT KDS MODAL ── */}
      <AnimatePresence>
        {showModal && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4"
            onClick={() => setShowModal(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 10 }}
              className="bg-[#0f0f0f] border border-amber-500/25 rounded-2xl sm:rounded-3xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex justify-between items-center border-b border-white/5 pb-3">
                <div>
                  <h3 className="font-serif font-black text-lg text-gray-100">
                    {editingStation ? `Edit KDS — ${editingStation.name}` : 'Create New KDS Display'}
                  </h3>
                  <p className="text-[11px] text-gray-500">Set station name, access PIN, and select dishes routed here</p>
                </div>
                <button onClick={() => setShowModal(false)} className="text-gray-500 hover:text-gray-300 cursor-pointer">
                  <XCircle size={18} />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      KDS Name <span className="text-amber-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Bar, Tandoor, Main Kitchen"
                      value={formData.name}
                      onChange={e => setFormData({ ...formData, name: e.target.value })}
                      className="w-full bg-[#181818] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      Access PIN (4–6 Digits) {!editingStation && <span className="text-amber-500">*</span>}
                    </label>
                    <div className="relative">
                      <input
                        type={showPin ? 'text' : 'password'}
                        inputMode="numeric"
                        maxLength={6}
                        placeholder={editingStation ? 'Leave blank to keep existing PIN' : 'e.g. 2468'}
                        value={formData.pin}
                        onChange={e => setFormData({ ...formData, pin: e.target.value.replace(/\D/g, '') })}
                        className="w-full bg-[#181818] border border-white/10 rounded-xl px-3.5 py-2.5 pr-10 text-sm text-amber-400 font-mono font-bold outline-none focus:border-amber-500/50"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPin(p => !p)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300 cursor-pointer"
                      >
                        {showPin ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      Description / Location
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Second floor pizza & pasta counter"
                      value={formData.description}
                      onChange={e => setFormData({ ...formData, description: e.target.value })}
                      className="w-full bg-[#181818] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                      Display Accent Color
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {COLOR_OPTIONS.map(c => (
                        <button
                          key={c.key}
                          type="button"
                          onClick={() => setFormData({ ...formData, color: c.key })}
                          className={`w-7 h-7 rounded-full ${c.dot} flex items-center justify-center transition-transform cursor-pointer ${
                            formData.color === c.key ? 'ring-2 ring-white scale-110' : 'opacity-50 hover:opacity-90'
                          }`}
                          title={c.label}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {editingStation && (
                  <label className="flex items-center gap-2 bg-[#161616] border border-white/10 rounded-xl px-3.5 py-2.5 cursor-pointer w-fit">
                    <input
                      type="checkbox"
                      checked={Number(formData.is_active) === 1}
                      onChange={e => setFormData({ ...formData, is_active: e.target.checked ? 1 : 0 })}
                      className="accent-amber-500 w-4 h-4"
                    />
                    <span className="text-xs font-bold text-gray-300">KDS Display Active (Accepts PIN logins)</span>
                  </label>
                )}

                {/* Dish Assignment Section */}
                <div className="border border-white/10 rounded-2xl p-3.5 bg-[#121212] space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <UtensilsCrossed size={14} className="text-amber-400" />
                      <span className="text-xs font-bold uppercase tracking-wider text-gray-200">
                        Dishes Routed to This KDS ({formData.dishIds.length} selected)
                      </span>
                    </div>
                    <div className="flex items-center gap-2 bg-[#1a1a1a] border border-white/10 rounded-lg px-2.5 py-1.5">
                      <Search size={13} className="text-gray-500" />
                      <input
                        type="text"
                        placeholder="Search dishes..."
                        value={dishSearch}
                        onChange={e => setDishSearch(e.target.value)}
                        className="bg-transparent text-xs text-gray-200 outline-none w-36"
                      />
                    </div>
                  </div>

                  <div className="max-h-60 overflow-y-auto space-y-3 pr-1">
                    {groupedDishes.length === 0 ? (
                      <p className="text-xs text-gray-600 text-center py-4">No dishes found.</p>
                    ) : (
                      groupedDishes.map(([cat, items]) => {
                        const allCatSelected = items.every(i => formData.dishIds.includes(i.id));
                        return (
                          <div key={cat} className="space-y-1.5">
                            <div className="flex items-center justify-between border-b border-white/5 pb-1">
                              <span className="text-[11px] font-black uppercase tracking-wider text-amber-400/90">
                                {cat} ({items.length})
                              </span>
                              <button
                                type="button"
                                onClick={() => toggleCategoryDishes(items)}
                                className="text-[10px] font-bold text-cyan-400 hover:underline cursor-pointer"
                              >
                                {allCatSelected ? 'Unselect All' : 'Select All'}
                              </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {items.map(dish => {
                                const checked = formData.dishIds.includes(dish.id);
                                return (
                                  <button
                                    key={dish.id}
                                    type="button"
                                    onClick={() => toggleDish(dish.id)}
                                    className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-left text-xs transition-all cursor-pointer ${
                                      checked
                                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                                        : 'bg-white/[0.02] border-white/5 text-gray-400 hover:text-gray-200'
                                    }`}
                                  >
                                    <span className="truncate font-medium">{dish.name}</span>
                                    <span className="text-[9px] text-gray-500 shrink-0 font-mono">
                                      {checked ? '✓' : dish.effective_station}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {formError && (
                  <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-xl p-2.5 flex items-center gap-1.5">
                    <AlertCircle size={14} className="shrink-0" /> {formError}
                  </p>
                )}

                <div className="flex gap-3 pt-2 border-t border-white/5">
                  <button
                    type="button"
                    onClick={() => setShowModal(false)}
                    className="flex-1 py-2.5 rounded-xl border border-white/10 text-gray-400 hover:text-gray-200 font-bold text-xs uppercase tracking-wider cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="flex-1 py-2.5 bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black text-xs uppercase tracking-wider rounded-xl cursor-pointer disabled:opacity-50"
                  >
                    {isSubmitting ? 'Saving...' : editingStation ? 'Save Changes' : 'Create KDS'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AppDialog dialogState={dialogState} closeDialog={closeDialog} />
    </div>
  );
};

export default KdsManagementPage;
