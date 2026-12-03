import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api';
import { useAuthStore } from '../../store';
import {
  ShieldCheck, Sliders, Store, KeyRound, ExternalLink, LogOut, Save, RefreshCw,
  Grid, Monitor, Users, UserCheck, MenuSquare, QrCode, Utensils, BarChart3, Wallet,
  Bike, Flag, Percent, Leaf, Plus, Trash2, Pencil, CheckCircle2, AlertTriangle, Infinity as InfinityIcon
} from 'lucide-react';
import AppDialog, { useDialog } from '../../components/AppDialog';

const QUOTA_META = [
  { key: 'maxTables', usageKey: 'tables', label: 'Dining Tables', desc: 'Active dine-in tables Admin can create (excludes Takeaway & deleted tables)', icon: Grid, color: 'text-amber-400' },
  { key: 'maxKds', usageKey: 'kds', label: 'KDS Displays', desc: 'Separate PIN-protected kitchen/bar display screens', icon: Monitor, color: 'text-cyan-400' },
  { key: 'maxStaff', usageKey: 'staff', label: 'Staff Roster Profiles', desc: 'Employees tracked in attendance, overtime & payroll', icon: Users, color: 'text-emerald-400' },
  { key: 'maxWaiters', usageKey: 'waiters', label: 'Waiter Logins', desc: 'Waiter accounts & Google/PIN terminal logins', icon: UserCheck, color: 'text-blue-400' },
  { key: 'maxMenuItems', usageKey: 'menuItems', label: 'Menu Dishes', desc: 'Active dishes & combos in catalog', icon: MenuSquare, color: 'text-purple-400' },
];

const FEATURE_META = [
  { key: 'qrMenu', label: 'QR Code Menu & Customer Ordering', desc: 'Table QR codes, /menu links, and guest self-ordering', icon: QrCode },
  { key: 'kds', label: 'Multi-KDS & Kitchen Displays', desc: 'PIN-secured KDS stations (/admin/kds, /kds/*)', icon: Monitor },
  { key: 'waiterPortal', label: 'Waiter Portal & Logins', desc: 'Waiter terminal (/waiter) and Admin Waiters module', icon: UserCheck },
  { key: 'staffRoster', label: 'Staff Roster & Payroll', desc: 'Daily attendance grid, overtime & monthly salary payouts', icon: Users },
  { key: 'analyticsAi', label: 'AI Analytics & Recommendations', desc: 'Peak hours AI forecast, dish analytics & menu upsells', icon: BarChart3 },
  { key: 'shiftsZreport', label: 'Cash Register & Z-Report', desc: 'Shift cash drawer tracking, payouts & closing reports', icon: Wallet },
  { key: 'onlineDelivery', label: 'Takeaway, Delivery & Online Orders', desc: 'Takeaway, Home Delivery, Zomato & Swiggy dispatch options', icon: Bike },
  { key: 'receiptFunnel', label: 'Digital Receipts & Feedback Funnel', desc: 'WhatsApp digital receipts, ratings & issue reporting', icon: Flag },
  { key: 'taxConfig', label: 'Store Admin: Tax & Charges Editing', desc: 'Allow store Admin to edit GST/CGST/SGST & service charges', icon: Percent },
  { key: 'pureVegToggle', label: 'Store Admin: Pure Veg Toggle', desc: 'Allow store Admin to toggle Pure Veg mode from POS header', icon: Leaf },
];

const PLAN_PRESETS = [
  {
    name: 'Full Unlimited',
    limits: { maxTables: null, maxKds: null, maxStaff: null, maxWaiters: null, maxMenuItems: null },
    features: Object.fromEntries(FEATURE_META.map(f => [f.key, true]))
  },
  {
    name: 'POS Only (No QR Menu)',
    limits: { maxTables: 20, maxKds: 3, maxStaff: 25, maxWaiters: 6, maxMenuItems: 200 },
    features: {
      qrMenu: false, kds: true, waiterPortal: true, staffRoster: true, analyticsAi: true,
      shiftsZreport: true, onlineDelivery: true, receiptFunnel: true, taxConfig: true, pureVegToggle: true
    }
  },
  {
    name: 'Starter Cafe',
    limits: { maxTables: 10, maxKds: 2, maxStaff: 10, maxWaiters: 3, maxMenuItems: 100 },
    features: {
      qrMenu: true, kds: true, waiterPortal: true, staffRoster: false, analyticsAi: false,
      shiftsZreport: true, onlineDelivery: false, receiptFunnel: true, taxConfig: false, pureVegToggle: true
    }
  }
];

const SuperAdminDashboard = () => {
  const navigate = useNavigate();
  const { email: myEmail, logout } = useAuthStore();
  const { showAlert, showConfirm, dialogState, closeDialog } = useDialog();

  const [activeTab, setActiveTab] = useState('license'); // 'license' | 'store' | 'accounts'
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [features, setFeatures] = useState({});
  const [limits, setLimits] = useState({});
  const [usage, setUsage] = useState({});
  const [storeSettings, setStoreSettings] = useState({
    restaurant_name: 'Yummy Bites',
    google_review_url: '',
    owner_whatsapp: '',
    owner_email: '',
    whatsapp_country_code: '91',
    gstin: '',
    taxesEnabled: true,
    charges: [],
    pureVeg: false,
    nonVegDishCount: 0
  });
  const [storeAccounts, setStoreAccounts] = useState([]);
  const [systemHealth, setSystemHealth] = useState({});

  // Account modal state
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [editingAccount, setEditingAccount] = useState(null);
  const [accountForm, setAccountForm] = useState({ email: '', name: '', role: 'admin', password: '', pin: '' });
  const [accountError, setAccountError] = useState('');

  const fetchOverview = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get('/super-admin/overview');
      const d = res.data?.data || {};
      setFeatures(d.license?.features || {});
      setLimits(d.license?.limits || {});
      setUsage(d.usage || {});
      if (d.storeSettings) setStoreSettings(d.storeSettings);
      setStoreAccounts(d.storeAccounts || []);
      setSystemHealth(d.systemHealth || {});
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to load Super Admin overview.', { title: 'Error', danger: true });
    } finally {
      setLoading(false);
    }
  }, [showAlert]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const handleSaveLicense = async () => {
    setSaving(true);
    try {
      const res = await api.put('/super-admin/license', { features, limits });
      const d = res.data?.data || {};
      if (d.license) {
        setFeatures(d.license.features);
        setLimits(d.license.limits);
      }
      if (d.usage) setUsage(d.usage);
      await showAlert('Quotas and module feature switches saved & synced live across all terminals.', { title: 'Plan Updated' });
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to update license settings.', { title: 'Error', danger: true });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveStoreSettings = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.put('/super-admin/store-settings', storeSettings);
      if (res.data?.data) setStoreSettings(res.data.data);
      await showAlert('Store settings, tax rules, and food mode updated.', { title: 'Store Settings Saved' });
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to save store settings.', { title: 'Error', danger: true });
    } finally {
      setSaving(false);
    }
  };

  const openAccountModal = (acct = null) => {
    setAccountError('');
    if (acct) {
      setEditingAccount(acct);
      setAccountForm({ email: acct.email, name: acct.name || '', role: acct.role, password: '', pin: '' });
    } else {
      setEditingAccount(null);
      setAccountForm({ email: '', name: '', role: 'admin', password: '', pin: '' });
    }
    setShowAccountModal(true);
  };

  const handleSaveAccount = async (e) => {
    e.preventDefault();
    setAccountError('');
    try {
      if (editingAccount) {
        await api.put(`/super-admin/store-accounts/${editingAccount.id}`, accountForm);
      } else {
        await api.post('/super-admin/store-accounts', accountForm);
      }
      setShowAccountModal(false);
      fetchOverview();
    } catch (err) {
      setAccountError(err.response?.data?.message || 'Failed to save account.');
    }
  };

  const handleDeleteAccount = async (acct) => {
    const ok = await showConfirm(`Delete store account "${acct.email}"?`, { title: 'Delete Account', danger: true, confirmLabel: 'Delete' });
    if (!ok) return;
    try {
      await api.delete(`/super-admin/store-accounts/${acct.id}`);
      fetchOverview();
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Could not delete account.', { title: 'Error', danger: true });
    }
  };

  const handleAddCharge = () => {
    setStoreSettings(prev => ({
      ...prev,
      charges: [
        ...(prev.charges || []),
        { id: `charge_${Date.now()}`, name: 'New Charge', type: 'percent', rate: 5, enabled: true, applyTo: 'all' }
      ]
    }));
  };

  const handleLogout = () => {
    logout();
    navigate('/super-admin/login');
  };

  const inputCls = 'w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-gray-200 outline-none focus:border-violet-500/60 transition-all';

  return (
    <div className="min-h-screen bg-[#07070c] text-gray-200 font-sans">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 bg-[#0d0d16]/95 backdrop-blur-xl border-b border-violet-500/20 px-4 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-700 flex items-center justify-center shadow-[0_0_20px_rgba(139,92,246,0.3)] shrink-0">
            <ShieldCheck size={20} className="text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-serif font-black text-white">Super Admin Console</h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/15 border border-violet-500/35 text-violet-300">
                {storeSettings.restaurant_name || 'Instance'}
              </span>
            </div>
            <p className="text-[11px] text-gray-500 truncate">{myEmail}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => navigate('/admin/dashboard')}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-xs font-black uppercase tracking-wider transition-all cursor-pointer"
          >
            <Utensils size={14} /> Open Store Admin POS
          </button>
          <a
            href="/menu"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 text-xs font-bold transition-all"
          >
            <ExternalLink size={13} /> Menu
          </a>
          <button
            type="button"
            onClick={fetchOverview}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-400 hover:text-white cursor-pointer"
            title="Refresh"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 text-xs font-bold cursor-pointer"
          >
            <LogOut size={14} /> Logout
          </button>
        </div>
      </header>

      <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Tabs */}
        <div className="flex flex-wrap gap-2 bg-[#0e0e16] border border-white/10 p-1.5 rounded-2xl w-fit">
          {[
            { id: 'license', label: 'Quotas & Feature Controls', icon: Sliders },
            { id: 'store', label: 'Store Settings & Taxes', icon: Store },
            { id: 'accounts', label: 'Store Logins & System', icon: KeyRound },
          ].map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-lg'
                    : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'
                }`}
              >
                <Icon size={14} />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: QUOTAS & FEATURES */}
        {activeTab === 'license' && (
          <div className="space-y-6">
            {/* Presets Bar */}
            <div className="bg-[#0e0e16] border border-white/10 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-violet-300">Quick Plan Templates</p>
                <p className="text-[11px] text-gray-500">Apply a preset template below, customize any limit, then click Save.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {PLAN_PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => {
                      setLimits({ ...preset.limits });
                      setFeatures({ ...preset.features });
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-violet-500/15 border border-white/10 hover:border-violet-500/35 text-xs font-bold text-gray-300 hover:text-violet-200 transition-all cursor-pointer"
                  >
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Quotas Grid */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-serif font-black text-white">Usage Quotas &amp; Creation Limits</h2>
                <span className="text-xs text-gray-500">Set exact max cap or toggle Unlimited</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {QUOTA_META.map((q) => {
                  const Icon = q.icon;
                  const used = Number(usage[q.usageKey] || 0);
                  const cap = limits[q.key];
                  const isUnlimited = cap === null || cap === undefined;
                  const overLimit = !isUnlimited && used > cap;
                  const atLimit = !isUnlimited && used === cap;
                  const pct = isUnlimited || cap === 0 ? 0 : Math.min(100, Math.round((used / cap) * 100));

                  return (
                    <div key={q.key} className="bg-[#0e0e16] border border-white/10 rounded-2xl p-5 space-y-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                            <Icon size={17} className={q.color} />
                          </div>
                          <div>
                            <h3 className="font-bold text-sm text-gray-100">{q.label}</h3>
                            <p className="text-[11px] text-gray-500 leading-snug">{q.desc}</p>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs font-mono">
                          <span className="text-gray-400">In Use: <strong className="text-white">{used}</strong></span>
                          <span className={overLimit ? 'text-red-400 font-bold' : atLimit ? 'text-amber-400 font-bold' : 'text-emerald-400 font-bold'}>
                            {isUnlimited ? '∞ Unlimited' : `Max ${cap}`}
                          </span>
                        </div>
                        {!isUnlimited && (
                          <div className="h-2 rounded-full bg-white/5 overflow-hidden">
                            <div
                              className={`h-full transition-all ${overLimit ? 'bg-red-500' : atLimit ? 'bg-amber-500' : 'bg-violet-500'}`}
                              style={{ width: `${cap === 0 && used > 0 ? 100 : pct}%` }}
                            />
                          </div>
                        )}
                        {overLimit && (
                          <p className="text-[11px] text-amber-300 flex items-center gap-1 pt-0.5">
                            <AlertTriangle size={11} /> Existing {used} remain usable; new creation blocked until under {cap}.
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/5">
                        <label className="flex items-center gap-2 text-xs font-bold text-gray-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isUnlimited}
                            onChange={(e) => setLimits(prev => ({ ...prev, [q.key]: e.target.checked ? null : Math.max(1, used || 5) }))}
                            className="accent-violet-500 w-4 h-4"
                          />
                          <InfinityIcon size={14} className="text-violet-400" />
                          Unlimited
                        </label>
                        {!isUnlimited && (
                          <input
                            type="number"
                            min={0}
                            value={cap}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setLimits(prev => ({
                                ...prev,
                                [q.key]: raw === '' ? 0 : Math.max(0, parseInt(raw, 10) || 0)
                              }));
                            }}
                            className="w-24 bg-[#171722] border border-violet-500/30 rounded-xl px-3 py-1.5 text-sm font-mono font-bold text-violet-200 text-right outline-none focus:border-violet-400"
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Feature Toggles Grid */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-serif font-black text-white">Module &amp; Feature Access</h2>
                <span className="text-xs text-gray-500">Turn features ON or OFF for this store instance</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {FEATURE_META.map((f) => {
                  const Icon = f.icon;
                  const enabled = features[f.key] !== false;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setFeatures(prev => ({ ...prev, [f.key]: !enabled }))}
                      className={`text-left p-4 rounded-2xl border transition-all flex items-center justify-between gap-4 cursor-pointer ${
                        enabled
                          ? 'bg-emerald-500/[0.06] border-emerald-500/25 hover:border-emerald-500/45'
                          : 'bg-[#0e0e16] border-white/10 hover:border-white/20 opacity-80'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                          enabled ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400' : 'bg-white/5 border-white/10 text-gray-500'
                        }`}>
                          <Icon size={17} />
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-sm text-gray-100">{f.label}</p>
                          <p className="text-xs text-gray-500 mt-0.5">{f.desc}</p>
                        </div>
                      </div>
                      <div className={`w-12 h-6 rounded-full p-0.5 transition-all shrink-0 flex items-center ${
                        enabled ? 'bg-emerald-500 justify-end' : 'bg-white/15 justify-start'
                      }`}>
                        <span className="w-5 h-5 rounded-full bg-white shadow" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveLicense}
                className="flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white font-black text-xs uppercase tracking-wider shadow-[0_0_25px_rgba(139,92,246,0.3)] cursor-pointer disabled:opacity-50"
              >
                <Save size={15} /> {saving ? 'Saving...' : 'Save Plan Limits & Features'}
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: STORE SETTINGS & TAXES */}
        {activeTab === 'store' && (
          <form onSubmit={handleSaveStoreSettings} className="space-y-6">
            <div className="bg-[#0e0e16] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-5">
              <h2 className="text-base font-serif font-black text-white">Store Branding, Food Mode &amp; Contacts</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-gray-400 uppercase tracking-wider font-bold mb-1.5">Restaurant Name</label>
                  <input
                    type="text"
                    value={storeSettings.restaurant_name || ''}
                    onChange={(e) => setStoreSettings(p => ({ ...p, restaurant_name: e.target.value }))}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs text-gray-400 uppercase tracking-wider font-bold mb-1.5">GSTIN</label>
                  <input
                    type="text"
                    value={storeSettings.gstin || ''}
                    onChange={(e) => setStoreSettings(p => ({ ...p, gstin: e.target.value }))}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs text-gray-400 uppercase tracking-wider font-bold mb-1.5">Owner WhatsApp Number</label>
                  <input
                    type="text"
                    value={storeSettings.owner_whatsapp || ''}
                    onChange={(e) => setStoreSettings(p => ({ ...p, owner_whatsapp: e.target.value }))}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs text-gray-400 uppercase tracking-wider font-bold mb-1.5">Country Code</label>
                  <input
                    type="text"
                    value={storeSettings.whatsapp_country_code || '91'}
                    onChange={(e) => setStoreSettings(p => ({ ...p, whatsapp_country_code: e.target.value }))}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs text-gray-400 uppercase tracking-wider font-bold mb-1.5">Owner Email</label>
                  <input
                    type="email"
                    value={storeSettings.owner_email || ''}
                    onChange={(e) => setStoreSettings(p => ({ ...p, owner_email: e.target.value }))}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs text-gray-400 uppercase tracking-wider font-bold mb-1.5">Google Review URL</label>
                  <input
                    type="url"
                    value={storeSettings.google_review_url || ''}
                    onChange={(e) => setStoreSettings(p => ({ ...p, google_review_url: e.target.value }))}
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-bold text-gray-100 flex items-center gap-2">
                    <Leaf size={15} className="text-emerald-400" />
                    Restaurant Diet Mode
                  </p>
                  <p className="text-xs text-gray-500">
                    {storeSettings.nonVegDishCount > 0
                      ? `${storeSettings.nonVegDishCount} non-veg dish(es) currently in menu database.`
                      : 'No non-veg dishes in menu database.'}
                  </p>
                </div>
                <div className="flex bg-[#161622] border border-white/10 rounded-xl p-1">
                  <button
                    type="button"
                    onClick={() => setStoreSettings(p => ({ ...p, pureVeg: true }))}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${storeSettings.pureVeg ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35' : 'text-gray-400'}`}
                  >
                    Pure Veg
                  </button>
                  <button
                    type="button"
                    onClick={() => setStoreSettings(p => ({ ...p, pureVeg: false }))}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${!storeSettings.pureVeg ? 'bg-amber-500/20 text-amber-300 border border-amber-500/35' : 'text-gray-400'}`}
                  >
                    Veg &amp; Non-Veg
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-[#0e0e16] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-serif font-black text-white">Tax &amp; Service Charges</h2>
                  <p className="text-xs text-gray-500">Super Admin can modify billing taxes even when locked from Store Admin.</p>
                </div>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-2 text-xs font-bold text-gray-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(storeSettings.taxesEnabled)}
                      onChange={(e) => setStoreSettings(p => ({ ...p, taxesEnabled: e.target.checked }))}
                      className="accent-violet-500 w-4 h-4"
                    />
                    Taxes Enabled
                  </label>
                  <button
                    type="button"
                    onClick={handleAddCharge}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-violet-500/15 border border-violet-500/35 text-violet-300 text-xs font-bold cursor-pointer"
                  >
                    <Plus size={13} /> Add Rule
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {(storeSettings.charges || []).map((ch, idx) => (
                  <div key={ch.id || idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white/[0.03] border border-white/10 rounded-xl p-3">
                    <input
                      type="text"
                      value={ch.name}
                      onChange={(e) => setStoreSettings(p => ({
                        ...p,
                        charges: p.charges.map((item, i) => i === idx ? { ...item, name: e.target.value } : item)
                      }))}
                      className="sm:col-span-3 bg-[#151520] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-gray-200"
                    />
                    <select
                      value={ch.type}
                      onChange={(e) => setStoreSettings(p => ({
                        ...p,
                        charges: p.charges.map((item, i) => i === idx ? { ...item, type: e.target.value } : item)
                      }))}
                      className="sm:col-span-2 bg-[#151520] border border-white/10 rounded-lg px-2 py-1.5 text-xs text-gray-200"
                    >
                      <option value="percent">Percent (%)</option>
                      <option value="fixed">Fixed (₹)</option>
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={ch.rate}
                      onChange={(e) => setStoreSettings(p => ({
                        ...p,
                        charges: p.charges.map((item, i) => i === idx ? { ...item, rate: parseFloat(e.target.value) || 0 } : item)
                      }))}
                      className="sm:col-span-2 bg-[#151520] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-gray-200 font-mono"
                    />
                    <select
                      value={ch.applyTo || 'all'}
                      onChange={(e) => setStoreSettings(p => ({
                        ...p,
                        charges: p.charges.map((item, i) => i === idx ? { ...item, applyTo: e.target.value } : item)
                      }))}
                      className="sm:col-span-3 bg-[#151520] border border-white/10 rounded-lg px-2 py-1.5 text-xs text-gray-200"
                    >
                      <option value="all">All Order Types</option>
                      <option value="dine_in">Dine-In Only</option>
                      <option value="takeaway">Takeaway Only</option>
                      <option value="delivery">Delivery Only</option>
                    </select>
                    <div className="sm:col-span-2 flex items-center justify-end gap-2">
                      <input
                        type="checkbox"
                        checked={ch.enabled !== false}
                        onChange={(e) => setStoreSettings(p => ({
                          ...p,
                          charges: p.charges.map((item, i) => i === idx ? { ...item, enabled: e.target.checked } : item)
                        }))}
                        className="accent-violet-500 w-4 h-4"
                        title="Enabled"
                      />
                      <button
                        type="button"
                        onClick={() => setStoreSettings(p => ({ ...p, charges: p.charges.filter((_, i) => i !== idx) }))}
                        className="p-1.5 text-red-400 hover:bg-red-500/15 rounded-lg cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-black text-xs uppercase tracking-wider cursor-pointer disabled:opacity-50"
              >
                <Save size={15} /> {saving ? 'Saving...' : 'Save Store Settings'}
              </button>
            </div>
          </form>
        )}

        {/* TAB 3: STORE LOGINS & SYSTEM */}
        {activeTab === 'accounts' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[
                { label: 'Active Tables', val: systemHealth.activeTables ?? 0 },
                { label: 'Total Orders', val: systemHealth.totalOrders ?? 0 },
                { label: 'Active Orders', val: systemHealth.activeOrders ?? 0 },
                { label: 'Active KOTs', val: systemHealth.activeKots ?? 0 },
                { label: 'DB Size', val: `${((systemHealth.dbSizeBytes || 0) / 1024).toFixed(0)} KB` },
              ].map(s => (
                <div key={s.label} className="bg-[#0e0e16] border border-white/10 rounded-2xl p-4 text-center">
                  <p className="text-xl font-black text-violet-300 font-mono">{s.val}</p>
                  <p className="text-[10px] text-gray-500 uppercase tracking-widest mt-1">{s.label}</p>
                </div>
              ))}
            </div>

            <div className="bg-[#0e0e16] border border-white/10 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-serif font-black text-white">Admin, Manager &amp; Super Admin Accounts</h2>
                  <p className="text-xs text-gray-500">Manage client store credentials or update your Super Admin password.</p>
                </div>
                <button
                  type="button"
                  onClick={() => openAccountModal()}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs uppercase tracking-wider cursor-pointer"
                >
                  <Plus size={14} /> Add Store Admin / Manager
                </button>
              </div>
              <div className="divide-y divide-white/5">
                {storeAccounts.map(acct => (
                  <div key={acct.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-white/[0.02]">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-gray-100">{acct.name || acct.email}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                          acct.role === 'superadmin'
                            ? 'bg-violet-500/20 text-violet-300 border-violet-500/35'
                            : acct.role === 'admin'
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                              : 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                        }`}>
                          {acct.role}
                        </span>
                        {acct.has_pin === 1 && acct.role !== 'superadmin' && (
                          <span className="text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 rounded-full">
                            4-Digit PIN Set
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 mt-0.5">{acct.email}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openAccountModal(acct)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-gray-300 cursor-pointer"
                      >
                        <Pencil size={12} /> Edit / Password
                      </button>
                      {acct.role !== 'superadmin' && (
                        <button
                          type="button"
                          onClick={() => handleDeleteAccount(acct)}
                          className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Account Modal */}
      {showAccountModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setShowAccountModal(false)}>
          <div className="bg-[#0e0e16] border border-violet-500/30 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-serif font-black text-white">
              {editingAccount ? `Edit Account (${editingAccount.role})` : 'Add Store Admin / Manager'}
            </h3>
            <form onSubmit={handleSaveAccount} className="space-y-3">
              <div>
                <label className="block text-xs text-gray-400 uppercase font-bold mb-1">Display Name</label>
                <input required type="text" value={accountForm.name} onChange={e => setAccountForm(p => ({ ...p, name: e.target.value }))} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs text-gray-400 uppercase font-bold mb-1">Email</label>
                <input required type="email" value={accountForm.email} onChange={e => setAccountForm(p => ({ ...p, email: e.target.value }))} className={inputCls} />
              </div>
              {(!editingAccount || editingAccount.role !== 'superadmin') && (
                <div>
                  <label className="block text-xs text-gray-400 uppercase font-bold mb-1">Role</label>
                  <select value={accountForm.role} onChange={e => setAccountForm(p => ({ ...p, role: e.target.value }))} className={inputCls}>
                    <option value="admin">Admin</option>
                    <option value="manager">Manager</option>
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs text-gray-400 uppercase font-bold mb-1">
                  {editingAccount ? 'New Password (leave blank to keep current)' : 'Password (min 6 chars)'}
                </label>
                <input
                  type="password"
                  required={!editingAccount}
                  value={accountForm.password}
                  onChange={e => setAccountForm(p => ({ ...p, password: e.target.value }))}
                  className={inputCls}
                />
              </div>
              {(!editingAccount || editingAccount.role !== 'superadmin') && (
                <div>
                  <label className="block text-xs text-gray-400 uppercase font-bold mb-1">Quick-Switch 4-Digit PIN (optional)</label>
                  <input
                    type="text"
                    maxLength={4}
                    inputMode="numeric"
                    value={accountForm.pin}
                    onChange={e => setAccountForm(p => ({ ...p, pin: e.target.value.replace(/\D/g, '') }))}
                    placeholder="e.g. 1234"
                    className={inputCls}
                  />
                </div>
              )}
              {accountError && (
                <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl p-2.5">{accountError}</p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAccountModal(false)} className="px-4 py-2 rounded-xl bg-white/5 text-gray-400 text-xs font-bold cursor-pointer">Cancel</button>
                <button type="submit" className="px-5 py-2 rounded-xl bg-violet-600 text-white text-xs font-black uppercase tracking-wider cursor-pointer">Save</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AppDialog dialogState={dialogState} closeDialog={closeDialog} />
    </div>
  );
};

export default SuperAdminDashboard;
