import { useEffect, useState, useRef, useCallback } from 'react';
import { Outlet, Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../store';
import { LayoutDashboard, ListOrdered, Utensils, MenuSquare, Grid, BarChart3, History, LogOut, Users, Bell, Flag, XCircle, CalendarDays, Wallet, KeyRound, Percent, Menu, X, Monitor, Leaf, ShieldCheck, Lock, RotateCcw, AlertTriangle } from 'lucide-react';
import { io } from 'socket.io-client';
import api from '../../api';
import PinSwitchModal from '../../components/common/PinSwitchModal';
import AppDialog, { useDialog } from '../../components/AppDialog';

const playChime = () => {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    
    const playTone = (freq, time, duration) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = 'sine';
      osc.frequency.value = freq;
      
      gain.gain.setValueAtTime(0, time);
      gain.gain.linearRampToValueAtTime(0.15, time + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      
      osc.start(time);
      osc.stop(time + duration);
    };

    const now = ctx.currentTime;
    playTone(587.33, now, 0.6); // D5
    playTone(880.00, now + 0.12, 0.8); // A5
  } catch (e) {
    console.error('Audio failed to play:', e);
  }
};

const playHelpAlarm = () => {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const now = ctx.currentTime;
    
    const playBeep = (freq, start, duration) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.25, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration);
    };
    
    playBeep(880.00, now, 0.15);      // A5 beep
    playBeep(880.00, now + 0.2, 0.15); // A5 beep
  } catch (e) {
    console.error('Audio failed to play:', e);
  }
};

const AdminLayout = () => {
  const { logout, email, role } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const { showAlert, showConfirm, dialogState, closeDialog } = useDialog();

  const handleLogout = () => {
    logout();
    navigate('/admin/login');
  };

  const [hasBillRequests, setHasBillRequests] = useState(false);
  const [helpRequests, setHelpRequests] = useState([]);
  const [unreadReportsCount, setUnreadReportsCount] = useState(0);
  const [showPinSwitch, setShowPinSwitch] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pureVeg, setPureVeg] = useState(false);
  const [dietaryMode, setDietaryMode] = useState('all'); // 'pure_veg' | 'veg_jain' | 'all'
  const [nonVegDishCount, setNonVegDishCount] = useState(0);
  const [updatingPureVeg, setUpdatingPureVeg] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetOptions, setResetOptions] = useState({ clearMenu: false, clearHistoryAndBilling: true });
  const [resettingStore, setResettingStore] = useState(false);
  const [license, setLicense] = useState({ features: {}, limits: {} });
  const [usage, setUsage] = useState({});
  const [costPriceStatus, setCostPriceStatus] = useState({ reportsUnlocked: true, pendingCount: 0, totalDishes: 0 });
  const socketRef = useRef(null);
  const helpRequestsRef = useRef([]);

  const fetchSettingsState = useCallback(async () => {
    try {
      const res = await api.get('/settings');
      const d = res.data?.data || {};
      const nextPureVeg = Boolean(d.pureVeg);
      const nextDietaryMode = d.dietaryMode || (nextPureVeg ? 'pure_veg' : 'all');
      setPureVeg(nextPureVeg);
      setDietaryMode(nextDietaryMode);
      setNonVegDishCount(Number(d.nonVegDishCount) || 0);
      if (d.features || d.limits) {
        setLicense({ features: d.features || {}, limits: d.limits || {} });
      }
      if (d.usage) setUsage(d.usage);
      if (d.costPriceStatus) setCostPriceStatus(d.costPriceStatus);
      return { pureVeg: nextPureVeg, dietaryMode: nextDietaryMode, nonVegDishCount: Number(d.nonVegDishCount) || 0 };
    } catch (e) {
      console.error('Error fetching restaurant settings:', e);
      return { pureVeg, dietaryMode, nonVegDishCount };
    }
  }, []);

  const canChangePureVeg = role === 'superadmin' || (role === 'admin' && license.features?.pureVegToggle !== false);

  const handleSetDietaryMode = async (targetMode) => {
    if (!canChangePureVeg || targetMode === dietaryMode || updatingPureVeg) return;

    const latest = await fetchSettingsState();
    const hiddenCount = latest.nonVegDishCount || 0;
    const targetIsVegOnly = targetMode === 'pure_veg' || targetMode === 'veg_jain';
    const currentIsVegOnly = latest.pureVeg;

    let confirmed = true;
    if (targetIsVegOnly && !currentIsVegOnly) {
      const modeLabel = targetMode === 'veg_jain' ? 'Veg & Jain' : 'Pure Veg';
      confirmed = await showConfirm(
        hiddenCount > 0
          ? `You currently have ${hiddenCount} non-veg dish${hiddenCount === 1 ? '' : 'es'} in your menu.\n\nEnabling ${modeLabel} mode will hide all non-veg dishes, remove Veg badges on dish cards, and lock new dishes to Veg.\n\nNo dishes will be deleted — switching back to Veg & Non-Veg restores them.`
          : `Non-veg options and redundant Veg dish labels will be hidden across Admin, POS, and Customer menus in ${modeLabel} mode.`,
        {
          title: `Enable ${modeLabel} Mode?`,
          confirmLabel: `Enable ${modeLabel}`,
          cancelLabel: 'Cancel'
        }
      );
    } else if (!targetIsVegOnly && currentIsVegOnly) {
      confirmed = await showConfirm(
        hiddenCount > 0
          ? `Switching to Veg & Non-Veg mode will restore Veg/Non-Veg options everywhere and make ${hiddenCount} previously hidden non-veg dish${hiddenCount === 1 ? '' : 'es'} visible again.`
          : 'Switching to Veg & Non-Veg mode will allow adding and filtering both Veg and Non-Veg dishes.',
        {
          title: 'Enable Veg & Non-Veg Mode?',
          confirmLabel: 'Enable Both',
          cancelLabel: 'Cancel'
        }
      );
    }

    if (!confirmed) return;

    setUpdatingPureVeg(true);
    try {
      const res = await api.put('/settings', { dietaryMode: targetMode });
      const saved = res.data?.data || {};
      const nextPureVeg = Boolean(saved.pureVeg);
      const nextDietaryMode = saved.dietaryMode || targetMode;
      const nextCount = Number(saved.nonVegDishCount) || 0;
      setPureVeg(nextPureVeg);
      setDietaryMode(nextDietaryMode);
      setNonVegDishCount(nextCount);
      window.dispatchEvent(
        new CustomEvent('restaurantConfigUpdated', {
          detail: { pureVeg: nextPureVeg, dietaryMode: nextDietaryMode, nonVegDishCount: nextCount }
        })
      );
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to update restaurant food mode.', {
        title: 'Update Failed',
        danger: true
      });
    } finally {
      setUpdatingPureVeg(false);
    }
  };

  const handleConfirmStoreReset = async () => {
    if (!resetOptions.clearMenu && !resetOptions.clearHistoryAndBilling) {
      return showAlert('Please select at least one option to reset.', { title: 'Select Option' });
    }
    setResettingStore(true);
    try {
      const res = await api.post('/settings/reset-store-data', resetOptions);
      setShowResetModal(false);
      await fetchSettingsState();
      window.dispatchEvent(new CustomEvent('storeDataReset', { detail: res.data?.data || resetOptions }));
      await showAlert(res.data?.message || 'Store data reset completed cleanly.', {
        title: 'Reset Complete'
      });
    } catch (err) {
      await showAlert(err.response?.data?.message || 'Failed to reset store data.', {
        title: 'Reset Failed',
        danger: true
      });
    } finally {
      setResettingStore(false);
    }
  };

  useEffect(() => {
    const openResetHandler = (e) => {
      const detail = e?.detail;
      if (detail && typeof detail === 'object') {
        setResetOptions({
          clearMenu: Boolean(detail.clearMenu),
          clearHistoryAndBilling: Boolean(detail.clearHistoryAndBilling)
        });
      }
      setShowResetModal(true);
    };
    window.addEventListener('openStoreResetModal', openResetHandler);
    return () => window.removeEventListener('openStoreResetModal', openResetHandler);
  }, []);

  useEffect(() => {
    helpRequestsRef.current = helpRequests;
  }, [helpRequests]);

  useEffect(() => {
    const checkRequests = () => {
      try {
        const stored = localStorage.getItem('billRequestedTables');
        if (stored) {
          const reqs = JSON.parse(stored);
          setHasBillRequests(reqs.length > 0);
        } else {
          setHasBillRequests(false);
        }
      } catch (e) { }
    };

    checkRequests();
    window.addEventListener('storage', checkRequests);
    window.addEventListener('billRequestsUpdated', checkRequests);

    const SOCKET_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
    const socket = io(`${SOCKET_URL}/admin`);
    socketRef.current = socket;

    socket.on('notification:bill_request', (data) => {
      try {
        const stored = localStorage.getItem('billRequestedTables');
        const reqs = stored ? new Set(JSON.parse(stored)) : new Set();
        reqs.add(data.tableId || data.tableNumber);
        localStorage.setItem('billRequestedTables', JSON.stringify([...reqs]));
        setHasBillRequests(true);
        window.dispatchEvent(new Event('billRequestsUpdated'));
        playChime();
      } catch (e) { }
    });

    socket.on('help:list', (list) => {
      if (list.length > helpRequestsRef.current.length) {
        playHelpAlarm();
      }
      setHelpRequests(list);
    });

    const fetchActiveReportsCount = async () => {
      try {
        const res = await api.get('/reports/active');
        const active = res.data.data || [];
        setUnreadReportsCount(active.length);
      } catch (e) {
        console.error('Error fetching active reports count:', e);
      }
    };
    fetchActiveReportsCount();
    fetchSettingsState();

    socket.on('settings:restaurantUpdated', (payload) => {
      if (!payload) return;
      const nextPureVeg = Boolean(payload.pureVeg);
      const nextDietaryMode = payload.dietaryMode || (nextPureVeg ? 'pure_veg' : 'all');
      setPureVeg(nextPureVeg);
      setDietaryMode(nextDietaryMode);
      if (payload.nonVegDishCount !== undefined) {
        setNonVegDishCount(Number(payload.nonVegDishCount) || 0);
      }
      window.dispatchEvent(
        new CustomEvent('restaurantConfigUpdated', {
          detail: { pureVeg: nextPureVeg, dietaryMode: nextDietaryMode, nonVegDishCount: Number(payload.nonVegDishCount) || 0 }
        })
      );
    });

    socket.on('settings:licenseUpdated', (payload) => {
      if (!payload) return;
      setLicense({
        features: payload.features || {},
        limits: payload.limits || {}
      });
      if (payload.usage) setUsage(payload.usage);
      window.dispatchEvent(new CustomEvent('restaurantConfigUpdated', { detail: { license: payload } }));
    });

    socket.on('menu:costStatusUpdated', (status) => {
      if (!status) return;
      setCostPriceStatus(status);
      window.dispatchEvent(new CustomEvent('costStatusUpdated', { detail: status }));
    });

    const handleLocalCostUpdate = (e) => {
      if (e?.detail) {
        setCostPriceStatus(e.detail);
      } else {
        fetchSettingsState();
      }
    };
    window.addEventListener('costStatusUpdated', handleLocalCostUpdate);

    socket.on('report:new', () => {
      setUnreadReportsCount(prev => prev + 1);
    });

    socket.on('report:resolved', () => {
      setUnreadReportsCount(prev => Math.max(0, prev - 1));
    });

    const intervalId = setInterval(() => {
      try {
        const stored = localStorage.getItem('billRequestedTables');
        if (stored) {
          const reqs = JSON.parse(stored);
          if (reqs.length > 0) {
            playChime();
          }
        }
      } catch (e) { }
    }, 15000);

    const helpIntervalId = setInterval(() => {
      if (helpRequestsRef.current.length > 0) {
        playHelpAlarm();
      }
    }, 5000);

    const handlePageHide = () => {
      if (socketRef.current) {
        socketRef.current.disconnect();
      }
    };

    const handlePageShow = (e) => {
      if (e.persisted && socketRef.current) {
        socketRef.current.connect();
        fetchActiveReportsCount();
      }
    };

    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      window.removeEventListener('storage', checkRequests);
      window.removeEventListener('billRequestsUpdated', checkRequests);
      window.removeEventListener('costStatusUpdated', handleLocalCostUpdate);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      clearInterval(intervalId);
      clearInterval(helpIntervalId);
      socket.disconnect();
    };
  }, []);

  const isSuperAdmin = role === 'superadmin';
  const feats = license.features || {};

  const allNavItems = [
    { name: 'Dashboard', path: '/admin/dashboard', icon: LayoutDashboard },
    { name: 'Orders', path: '/admin/orders', icon: ListOrdered },
    { name: 'Menu', path: '/admin/menu', icon: MenuSquare },
    { name: 'Tables', path: '/admin/tables', icon: Grid },
    { name: 'Staff Roster', path: '/admin/staff-roster', icon: CalendarDays, featureKey: 'staffRoster' },
    { name: 'Waiters', path: '/admin/waiters', icon: Users, featureKey: 'waiterPortal' },
    { name: 'Analytics', path: '/admin/analytics', icon: BarChart3, featureKey: 'analyticsAi' },
    { name: 'KOT History', path: '/admin/kot-history', icon: History, featureKey: 'kds' },
    { name: 'KDS Displays', path: '/admin/kds', icon: Monitor, featureKey: 'kds' },
    { name: 'Reports', path: '/admin/reports', icon: Flag, featureKey: 'receiptFunnel' },
    { name: 'Cancellations', path: '/admin/cancellations', icon: XCircle },
    { name: 'Shift / Z-Report', path: '/admin/shifts', icon: Wallet, featureKey: 'shiftsZreport' },
    { name: 'Tax & Charges', path: '/admin/taxes', icon: Percent, featureKey: 'taxConfig', superAdminAlways: true },
  ];

  const navItems = allNavItems.filter(item => {
    if (!item.featureKey) return true;
    if (isSuperAdmin && item.superAdminAlways) return true;
    return feats[item.featureKey] !== false;
  });

  const activeNavRule = allNavItems.find(item => location.pathname === item.path);
  const currentRouteBlocked = Boolean(
    activeNavRule?.featureKey &&
    !(isSuperAdmin && activeNavRule.superAdminAlways) &&
    feats[activeNavRule.featureKey] === false
  );

  const renderSidebarContent = (onNavClick) => (
    <>
      {/* Brand */}
      <div className="px-6 py-5 border-b border-white/5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-serif font-black bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-600 bg-clip-text text-transparent tracking-tight mb-0.5 flex items-center gap-2">
            <span className="truncate">Yummy Bites</span>
            {helpRequests.length > 0 && (
              <span className="bg-red-600 text-white font-black text-[10px] px-2 py-0.5 rounded-full animate-bounce shadow-[0_0_10px_rgba(239,68,68,0.5)] shrink-0">
                {helpRequests.length} HELP
              </span>
            )}
          </h2>
          <p className="text-xs text-gray-600 truncate font-medium">{email}</p>
        </div>
        {onNavClick && (
          <button
            type="button"
            onClick={onNavClick}
            className="lg:hidden p-1.5 rounded-lg bg-white/5 text-gray-400 hover:text-white cursor-pointer"
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {navItems.map(item => {
          const Icon = item.icon;
          const isActive = location.pathname === item.path;
          return (
            <Link
              key={item.path}
              to={item.path}
              onClick={onNavClick}
              className={`flex items-center justify-between px-4 py-3 rounded-xl font-medium text-sm transition-all duration-200 group
                ${isActive
                  ? 'bg-amber-500/10 border border-amber-500/20 text-amber-400 shadow-[0_0_15px_rgba(251,191,36,0.05)]'
                  : 'text-gray-500 hover:bg-white/5 hover:text-gray-300 border border-transparent'
                }`}
            >
              <div className="flex items-center gap-3">
                <Icon size={18} strokeWidth={isActive ? 2 : 1.5} className={isActive ? 'text-amber-500' : 'text-gray-600 group-hover:text-gray-400'} />
                {item.name}
              </div>
              {item.name === 'Tables' && hasBillRequests && (
                <span className="flex h-2.5 w-2.5 relative">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500"></span>
                </span>
              )}
              {item.name === 'Reports' && unreadReportsCount > 0 && (
                <span className="bg-red-600 text-white font-black text-[10px] w-5 h-5 rounded-full flex items-center justify-center shadow-[0_0_8px_rgba(220,38,38,0.4)]">
                  {unreadReportsCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Quick Switch PIN + Store Reset + Logout */}
      <div className="p-3 border-t border-white/5 space-y-1">
        {(role === 'admin' || role === 'superadmin') && (
          <button
            onClick={() => { if (onNavClick) onNavClick(); setShowResetModal(true); }}
            className="flex items-center gap-3 w-full px-4 py-2 text-rose-300/90 hover:text-rose-200 hover:bg-rose-500/10 rounded-xl font-bold text-xs uppercase tracking-wider transition-all border border-rose-500/20 cursor-pointer"
          >
            <RotateCcw size={15} />
            Reset / New Session
          </button>
        )}
        <button
          onClick={() => { if (onNavClick) onNavClick(); setShowPinSwitch(true); }}
          className="flex items-center gap-3 w-full px-4 py-2.5 text-amber-400/90 hover:text-amber-300 hover:bg-amber-500/10 rounded-xl font-bold text-xs uppercase tracking-wider transition-all border border-amber-500/20 cursor-pointer"
        >
          <KeyRound size={16} strokeWidth={1.75} />
          Switch User (PIN)
        </button>
        <button
          onClick={handleLogout}
          className="flex items-center gap-3 w-full px-4 py-3 text-red-400/70 hover:text-red-400 hover:bg-red-500/5 rounded-xl font-medium text-sm transition-all border border-transparent hover:border-red-500/10 cursor-pointer"
        >
          <LogOut size={18} strokeWidth={1.5} />
          Logout
        </button>
      </div>
    </>
  );

  return (
    <div className="h-screen overflow-hidden bg-[#0a0a0a] flex font-sans">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 bg-[#0f0f0f] border-r border-white/5 flex-col">
        {renderSidebarContent()}
      </aside>

      {/* Mobile & Tablet Slide-out Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div className="fixed inset-0 bg-black/75 backdrop-blur-sm" />
          <aside
            className="relative z-10 w-72 max-w-[85vw] bg-[#0f0f0f] border-r border-white/10 flex flex-col h-full shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            {renderSidebarContent(() => setMobileMenuOpen(false))}
          </aside>
        </div>
      )}

      <PinSwitchModal isOpen={showPinSwitch} onClose={() => setShowPinSwitch(false)} />

      {/* Main Content */}
      <main className="flex-1 min-w-0 overflow-hidden bg-[#0a0a0a] flex flex-col relative">
        {/* Top Header Banner */}
        <header className="bg-[#0f0f0f] border-b border-white/5 px-4 sm:px-6 lg:px-8 py-3.5 flex justify-between items-center gap-3 z-40 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-white/5 border border-white/10 text-gray-300 hover:text-white cursor-pointer shrink-0"
              aria-label="Open menu"
            >
              <Menu size={18} />
            </button>
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-gray-400 truncate">
              <span className="truncate">Admin Management Portal</span>
              {unreadReportsCount > 0 && (
                <span className="bg-red-500/10 border border-red-500/20 text-red-400 text-[10px] sm:text-xs px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full font-bold animate-pulse flex items-center gap-1.5 shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping"></span>
                  <span className="hidden sm:inline">{unreadReportsCount} Issue{unreadReportsCount > 1 ? 's' : ''} Reported</span>
                  <span className="sm:hidden">{unreadReportsCount} Issue{unreadReportsCount > 1 ? 's' : ''}</span>
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0 flex-wrap justify-end">
            {isSuperAdmin && (
              <Link
                to="/super-admin"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-violet-500/20 hover:bg-violet-500/30 border border-violet-500/40 text-violet-200 text-[11px] font-black uppercase tracking-wider transition-all"
              >
                <ShieldCheck size={13} className="text-violet-300" />
                <span>Super Admin Console</span>
              </Link>
            )}

            {/* Restaurant Diet Mode Toggle (Pure Veg | Veg & Jain | Veg & Non-Veg) */}
            <div
              className="flex items-center bg-[#151515] border border-white/10 rounded-full p-0.5 shadow-inner flex-wrap"
              title={canChangePureVeg ? 'Set restaurant food mode: Pure Veg, Veg & Jain, or Veg & Non-Veg' : 'Food mode is locked by Super Admin'}
            >
              <button
                type="button"
                disabled={!canChangePureVeg || updatingPureVeg}
                onClick={() => handleSetDietaryMode('pure_veg')}
                className={`flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${
                  dietaryMode === 'pure_veg'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-[0_0_12px_rgba(16,185,129,0.25)]'
                    : 'text-gray-400 hover:text-gray-200 border border-transparent'
                } ${!canChangePureVeg ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
              >
                <Leaf size={11} className={dietaryMode === 'pure_veg' ? 'text-emerald-400' : 'text-gray-500'} />
                <span>Pure Veg</span>
              </button>
              <button
                type="button"
                disabled={!canChangePureVeg || updatingPureVeg}
                onClick={() => handleSetDietaryMode('veg_jain')}
                className={`flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${
                  dietaryMode === 'veg_jain'
                    ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40 shadow-[0_0_12px_rgba(20,184,166,0.25)]'
                    : 'text-gray-400 hover:text-gray-200 border border-transparent'
                } ${!canChangePureVeg ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
              >
                <span>Veg &amp; Jain</span>
              </button>
              <button
                type="button"
                disabled={!canChangePureVeg || updatingPureVeg}
                onClick={() => handleSetDietaryMode('all')}
                className={`flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${
                  dietaryMode === 'all'
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                    : 'text-gray-400 hover:text-gray-200 border border-transparent'
                } ${!canChangePureVeg ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
              >
                <span className="hidden sm:inline">Veg &amp; Non-Veg</span>
                <span className="sm:hidden">Veg + Non-Veg</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowPinSwitch(true)}
              className="lg:hidden px-2.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-400 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <KeyRound size={12} /> PIN
            </button>
            {helpRequests.length > 0 ? (
              <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-[10px] sm:text-xs font-bold px-2.5 sm:px-3 py-1.5 rounded-full flex items-center gap-1.5 sm:gap-2 animate-pulse">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-ping"></span>
                <span>{helpRequests.length} Help</span>
              </div>
            ) : (
              <div className="hidden sm:flex bg-green-500/10 border border-green-500/20 text-green-500 text-xs font-bold px-3 py-1.5 rounded-full items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-green-500"></span>
                <span>All Customers Assisted</span>
              </div>
            )}
          </div>
        </header>

        <div className="flex-1 overflow-auto">
          {currentRouteBlocked ? (
            <div className="min-h-[70vh] flex items-center justify-center p-6">
              <div className="max-w-md w-full bg-[#0f0f0f] border border-white/10 rounded-3xl p-8 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center mx-auto text-violet-300">
                  <Lock size={22} />
                </div>
                <h2 className="text-xl font-serif font-black text-white">Module Disabled</h2>
                <p className="text-xs text-gray-400 leading-relaxed">
                  The <strong className="text-gray-200">{activeNavRule?.name}</strong> module is not enabled for this store instance. Contact your Super Admin to activate it.
                </p>
              </div>
            </div>
          ) : (
            <Outlet context={{ pureVeg, dietaryMode, nonVegDishCount, license, usage, costPriceStatus, refreshRestaurantSettings: fetchSettingsState }} />
          )}
        </div>

        {/* Store Reset / Start New Session Modal */}
        {showResetModal && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[110] flex items-center justify-center p-4" onClick={() => !resettingStore && setShowResetModal(false)}>
            <div className="bg-[#0f0f0f] border border-rose-500/30 rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
              <div className="px-6 py-5 border-b border-white/10 flex justify-between items-center bg-rose-500/5">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-rose-500/15 text-rose-400">
                    <AlertTriangle size={18} />
                  </div>
                  <div>
                    <h3 className="font-serif font-black text-lg text-white">Reset Store / Start New Session</h3>
                    <p className="text-[11px] text-gray-400">Permanently clear selected data. Tables, Staff, Users &amp; Settings stay safe.</p>
                  </div>
                </div>
                <button onClick={() => !resettingStore && setShowResetModal(false)} className="p-1.5 rounded-full bg-white/5 text-gray-400 hover:text-white">
                  <X size={16} />
                </button>
              </div>

              <div className="p-6 space-y-3">
                <label className="flex items-start gap-3 p-4 rounded-2xl border border-white/10 bg-white/[0.03] hover:border-rose-500/30 cursor-pointer transition-all">
                  <input
                    type="checkbox"
                    checked={resetOptions.clearHistoryAndBilling}
                    onChange={e => setResetOptions(prev => ({ ...prev, clearHistoryAndBilling: e.target.checked }))}
                    className="accent-rose-500 w-4 h-4 mt-0.5 shrink-0"
                  />
                  <div>
                    <p className="font-bold text-sm text-gray-100">Start Fresh Session (Clear Orders, KOT, Billing &amp; Shifts)</p>
                    <p className="text-xs text-gray-400 mt-1">
                      Clears all active/past Orders, Billing records, KOT History, Cash Register shifts, Payouts, Cancellations, Feedback, and Customer Reports; marks all tables Free and restarts from #1.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-4 rounded-2xl border border-white/10 bg-white/[0.03] hover:border-rose-500/30 cursor-pointer transition-all">
                  <input
                    type="checkbox"
                    checked={resetOptions.clearMenu}
                    onChange={e => setResetOptions(prev => ({ ...prev, clearMenu: e.target.checked }))}
                    className="accent-rose-500 w-4 h-4 mt-0.5 shrink-0"
                  />
                  <div>
                    <p className="font-bold text-sm text-gray-100">Clear Whole Menu (Dishes, Categories, Sizes &amp; Add-ons)</p>
                    <p className="text-xs text-gray-400 mt-1">
                      Removes every dish, size, add-on, and category so you can upload a brand-new menu from scratch via Excel Import.
                    </p>
                  </div>
                </label>

                <div className="pt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setResetOptions({ clearMenu: true, clearHistoryAndBilling: true })}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-300 text-[11px] font-bold hover:bg-rose-500/20 cursor-pointer"
                  >
                    Select Full Fresh Start (Menu + Everything)
                  </button>
                </div>
              </div>

              <div className="px-6 py-4 border-t border-white/10 bg-[#0b0b0b] flex justify-end gap-3">
                <button
                  type="button"
                  disabled={resettingStore}
                  onClick={() => setShowResetModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-gray-300 text-xs font-bold hover:bg-white/10 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={resettingStore || (!resetOptions.clearMenu && !resetOptions.clearHistoryAndBilling)}
                  onClick={handleConfirmStoreReset}
                  className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-40"
                >
                  {resettingStore ? 'Resetting...' : 'Confirm Reset'}
                </button>
              </div>
            </div>
          </div>
        )}

        <AppDialog dialogState={dialogState} closeDialog={closeDialog} />

        {/* Floating Help Requests Alert Panel */}
        {helpRequests.length > 0 && (
          <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-80 z-[100] flex flex-col gap-3 max-h-[85vh] overflow-y-auto">
            {helpRequests.map((req) => (
              <div 
                key={req.id} 
                className="bg-[#0f0f0f]/95 border-2 border-red-500 rounded-2xl p-4 shadow-[0_0_25px_rgba(239,68,68,0.35)] backdrop-blur-xl animate-[pulse_2s_infinite] transition-all flex flex-col gap-3 relative overflow-hidden"
              >
                {/* pulsing backdrop */}
                <div className="absolute inset-0 bg-red-500/5 animate-[pulse_1.5s_infinite] pointer-events-none"></div>

                <div className="flex justify-between items-start z-10">
                  <div>
                    <h3 className="font-serif font-black text-lg text-white leading-tight flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-red-500 animate-ping"></span>
                      {req.tableNumber}
                    </h3>
                    <p className="text-red-400 text-xs font-bold uppercase tracking-widest mt-1">
                      Waiting for Assistance
                    </p>
                  </div>
                  <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">
                    {new Date(req.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                  </span>
                </div>
                
                <button
                  onClick={() => socketRef.current?.emit('help:resolve', { tableId: req.id })}
                  className="w-full bg-red-600 hover:bg-red-500 text-white text-xs font-black py-3 rounded-xl transition-all uppercase tracking-widest z-10 cursor-pointer shadow-[0_4px_12px_rgba(239,68,68,0.2)] hover:scale-[1.02] active:scale-95"
                >
                  Resolved
                </button>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
};

export default AdminLayout;
