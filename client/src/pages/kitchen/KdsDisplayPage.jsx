import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../../api';
import { useAuthStore } from '../../store';
import { useKOTSocket, bindSocketBfcache } from '../../hooks/useSocket';
import { io } from 'socket.io-client';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Clock, ChefHat, CheckCircle2, History, ShoppingBag, Bike, Globe,
  XCircle, Lock, LogOut, AlertCircle, Monitor, ArrowRight, BellRing, BellOff
} from 'lucide-react';
import { KDS_TOKEN_KEY } from './KdsPinPortal';
import {
  getNotificationPermission,
  requestKdsNotificationPermission,
  ensureKdsServiceWorker,
  showKotPushNotification
} from '../../utils/kdsNotifications';

const STATUS_CONFIG = {
  received: {
    glow: 'shadow-[0_0_20px_rgba(148,163,184,0.15)]',
    border: 'border-slate-500/40',
    bar: 'bg-slate-400',
    badge: 'bg-slate-500/10 text-slate-400 border-slate-500/20',
  },
  accepted: {
    glow: 'shadow-[0_0_20px_rgba(59,130,246,0.2)]',
    border: 'border-blue-500/40',
    bar: 'bg-blue-400',
    badge: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
  },
  preparing: {
    glow: 'shadow-[0_0_20px_rgba(251,146,60,0.2)]',
    border: 'border-orange-500/40',
    bar: 'bg-orange-400',
    badge: 'bg-orange-500/10 text-orange-400 border-orange-500/20',
  },
  ready: {
    glow: 'shadow-[0_0_25px_rgba(34,197,94,0.25)]',
    border: 'border-green-500/50',
    bar: 'bg-green-400',
    badge: 'bg-green-500/10 text-green-400 border-green-500/20',
  },
};

const COLOR_ACCENT = {
  amber: 'text-amber-400 border-amber-500/30 bg-amber-500/10',
  cyan: 'text-cyan-400 border-cyan-500/30 bg-cyan-500/10',
  emerald: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10',
  purple: 'text-purple-400 border-purple-500/30 bg-purple-500/10',
  orange: 'text-orange-400 border-orange-500/30 bg-orange-500/10',
  rose: 'text-rose-400 border-rose-500/30 bg-rose-500/10',
  blue: 'text-blue-400 border-blue-500/30 bg-blue-500/10',
};

const StationKotCard = ({ kot, slug, authHeader, onStatusUpdate }) => {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const start = new Date(kot.generated_at + 'Z').getTime();
    const update = () => setElapsed(Math.max(0, Math.floor((Date.now() - start) / 60000)));
    update();
    const id = setInterval(update, 30000);
    return () => clearInterval(id);
  }, [kot.generated_at]);

  const handleUpdate = async (status) => {
    try {
      await api.patch(`/kds/station/${slug}/kot/${kot.id}/status`, { status }, { headers: authHeader });
      onStatusUpdate(kot.id, status);
    } catch (err) {
      alert(err.response?.data?.message || 'Error updating KOT status');
    }
  };

  const cfg = STATUS_CONFIG[kot.status] || STATUS_CONFIG.received;
  const isUrgent = elapsed >= 15 && kot.status !== 'ready';
  const isTakeaway = kot.order_type === 'takeaway' || kot.table_number === 'Takeaway';
  const isDelivery = kot.order_type === 'delivery' || kot.table_number === 'Free Home Delivery';
  const resolvedTableLabel = isTakeaway
    ? 'Takeaway'
    : isDelivery
    ? 'Free Home Delivery'
    : kot.table_number || kot.tableNumber || '—';

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 16, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.92 }}
      className={`bg-[#0f0f0f] border ${cfg.border} rounded-2xl flex flex-col overflow-hidden ${cfg.glow}`}
    >
      <div className={`h-1 w-full ${cfg.bar} ${kot.status === 'ready' ? 'animate-pulse' : ''}`} />

      {isUrgent && (
        <div className="bg-red-500/10 border-b border-red-500/20 px-4 py-1.5 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-red-500 animate-ping inline-block" />
          <span className="text-red-400 text-xs font-black uppercase tracking-widest">Urgent — {elapsed}m</span>
        </div>
      )}

      <div className="flex justify-between items-start px-4 pt-4 pb-3 border-b border-white/5">
        <div className="min-w-0 pr-2">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg font-black text-amber-500 font-mono">{kot.kot_number}</h2>
            {isTakeaway && (
              <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center gap-1">
                <ShoppingBag size={10} /> Takeaway
              </span>
            )}
            {isDelivery && (
              <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-orange-500/20 text-orange-300 border border-orange-500/30 flex items-center gap-1">
                <Bike size={10} /> Delivery
              </span>
            )}
          </div>
          <p className="text-gray-100 font-bold text-base mt-0.5">{resolvedTableLabel}</p>
          {kot.online_platform && (
            <span className="inline-flex items-center gap-1 text-[11px] text-blue-400 font-bold mt-0.5">
              <Globe size={11} /> {kot.online_platform}
            </span>
          )}
          {kot.customer_name && (
            <span className="text-[11px] text-gray-400 block mt-0.5 truncate">{kot.customer_name}</span>
          )}
        </div>

        <div className="text-right shrink-0">
          <div className={`flex items-center gap-1 justify-end ${isUrgent ? 'text-red-400' : 'text-gray-500'}`}>
            <Clock size={12} />
            <span className="font-mono text-xs font-bold">{elapsed}m</span>
          </div>
          <span className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${cfg.badge}`}>
            {kot.status}
          </span>
        </div>
      </div>

      <div className="p-4 flex-1 space-y-2">
        {(kot.items || []).map((item, idx) => {
          const isCancelled = Boolean(item.is_cancelled);
          return (
            <div
              key={item.id || idx}
              className={`rounded-xl px-3 py-2 border ${isCancelled ? 'bg-red-500/5 border-red-500/20 opacity-60' : 'bg-[#161616] border-white/5'}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className={`text-sm font-black font-mono ${isCancelled ? 'line-through text-red-400' : 'text-amber-400'}`}>
                    {item.quantity}×
                  </span>
                  <span className={`text-sm font-bold ${isCancelled ? 'line-through text-gray-500' : 'text-gray-100'}`}>
                    {item.name}
                  </span>
                </div>
                {isCancelled && (
                  <span className="text-[10px] text-red-400 font-bold uppercase flex items-center gap-1 shrink-0">
                    <XCircle size={11} /> Cancelled
                  </span>
                )}
              </div>
              {item.special_notes && (
                <p className="text-[11px] text-amber-300/90 mt-1 italic">Note: {item.special_notes}</p>
              )}
            </div>
          );
        })}
      </div>

      <div className="px-4 pb-4 pt-1 flex gap-2">
        {kot.status === 'received' && (
          <button
            onClick={() => handleUpdate('accepted')}
            className="flex-1 py-2.5 bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 border border-blue-500/30 rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer"
          >
            Accept
          </button>
        )}
        {kot.status === 'accepted' && (
          <button
            onClick={() => handleUpdate('preparing')}
            className="flex-1 py-2.5 bg-orange-500/15 hover:bg-orange-500/25 text-orange-400 border border-orange-500/30 rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer"
          >
            Start Preparing
          </button>
        )}
        {kot.status === 'preparing' && (
          <button
            onClick={() => handleUpdate('ready')}
            className="flex-1 py-2.5 bg-green-500/15 hover:bg-green-500/25 text-green-400 border border-green-500/30 rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer"
          >
            Mark Ready
          </button>
        )}
        {kot.status === 'ready' && (
          <button
            onClick={() => handleUpdate('served')}
            className="flex-1 py-2.5 bg-purple-500/15 hover:bg-purple-500/25 text-purple-400 border border-purple-500/30 rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer flex items-center justify-center gap-1.5"
          >
            <CheckCircle2 size={14} /> Completed / Served
          </button>
        )}
      </div>
    </motion.div>
  );
};

const KdsDisplayPage = () => {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { token: adminToken, role: userRole } = useAuthStore();

  const [stationInfo, setStationInfo] = useState(null);
  const [notFoundError, setNotFoundError] = useState('');
  const [kdsToken, setKdsToken] = useState(() => sessionStorage.getItem(KDS_TOKEN_KEY(slug)) || '');
  const [unlocked, setUnlocked] = useState(false);

  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [verifying, setVerifying] = useState(false);

  const [kots, setKots] = useState([]);
  const [historyKots, setHistoryKots] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [filter, setFilter] = useState('all');
  const [notifPermission, setNotifPermission] = useState(() => getNotificationPermission());

  useEffect(() => {
    ensureKdsServiceWorker();
  }, []);

  const handleEnableNotifications = async () => {
    const next = await requestKdsNotificationPermission();
    setNotifPermission(next);
  };

  const isAdminSession = Boolean(adminToken && (userRole === 'admin' || userRole === 'manager'));
  const activeBearer = kdsToken || (isAdminSession ? adminToken : '');
  const authHeader = activeBearer ? { Authorization: `Bearer ${activeBearer}` } : {};

  // Fetch public station header info (name/color only)
  useEffect(() => {
    setNotFoundError('');
    setUnlocked(false);
    setKdsToken(sessionStorage.getItem(KDS_TOKEN_KEY(slug)) || '');
    api.get(`/kds/station/${slug}/public-info`)
      .then((res) => setStationInfo(res.data?.data || null))
      .catch((err) => {
        setNotFoundError(err.response?.data?.message || 'KDS display not found.');
      });
  }, [slug]);

  const fetchKots = useCallback(async () => {
    if (!activeBearer || !stationInfo) return;
    try {
      const res = await api.get(`/kds/station/${slug}/kot`, {
        headers: { Authorization: `Bearer ${activeBearer}` }
      });
      setKots(res.data?.data || []);
      setUnlocked(true);
    } catch (err) {
      if (err.response?.status === 401 || err.response?.status === 403) {
        sessionStorage.removeItem(KDS_TOKEN_KEY(slug));
        setKdsToken('');
        setUnlocked(false);
      }
    }
  }, [slug, activeBearer, stationInfo]);

  const fetchHistory = useCallback(async () => {
    if (!activeBearer || !stationInfo) return;
    try {
      const res = await api.get(`/kds/station/${slug}/history`, {
        headers: { Authorization: `Bearer ${activeBearer}` }
      });
      setHistoryKots(res.data?.data || []);
    } catch { }
  }, [slug, activeBearer, stationInfo]);

  useEffect(() => {
    if (stationInfo && activeBearer) {
      fetchKots();
    }
  }, [stationInfo, activeBearer, fetchKots]);

  useEffect(() => {
    if (unlocked && showHistory) {
      fetchHistory();
    }
  }, [unlocked, showHistory, fetchHistory]);

  const playChime = () => {
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      gain.gain.setValueAtTime(0.25, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.7);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.7);
    } catch { }
  };

  useKOTSocket(
    (newKot) => {
      if (!unlocked || !stationInfo) return;
      const kotStation = (newKot.station || 'Main Kitchen').trim();
      if (kotStation === stationInfo.name) {
        setKots((prev) => (prev.some((k) => k.id === newKot.id) ? prev : [...prev, newKot]));
        playChime();
        const tableLabel = newKot.order_type === 'takeaway'
          ? 'Takeaway'
          : newKot.order_type === 'delivery'
            ? 'Delivery'
            : (newKot.table_number || newKot.tableNumber || 'Table');
        const itemsSummary = (newKot.items || [])
          .slice(0, 4)
          .map((it) => `${it.quantity}x ${it.name}`)
          .join(', ');
        showKotPushNotification({
          kotNumber: newKot.kot_number || `KOT #${newKot.id}`,
          stationName: stationInfo.name,
          tableLabel,
          itemsSummary,
          url: `/kds/${slug}`
        });
      }
    },
    (update) => {
      if (!unlocked) return;
      setKots((prev) =>
        update.newStatus === 'served'
          ? prev.filter((k) => k.id !== update.kotId)
          : prev.map((k) => (k.id === update.kotId ? { ...k, status: update.newStatus } : k))
      );
    }
  );

  useEffect(() => {
    if (!unlocked) return;
    const SOCKET_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
    const socket = io(`${SOCKET_URL}/admin`);
    socket.on('order:itemCancelled', ({ orderItemId, orderId }) => {
      setKots((prev) =>
        prev.map((k) => (
          k.order_id !== orderId
            ? k
            : { ...k, items: (k.items || []).map((it) => (it.id === orderItemId ? { ...it, is_cancelled: 1 } : it)) }
        ))
      );
    });
    socket.on('table:transferred', fetchKots);
    const unbindBfcache = bindSocketBfcache(socket, fetchKots);
    return () => {
      unbindBfcache();
      socket.disconnect();
    };
  }, [unlocked, fetchKots]);

  const handleVerifyStationPin = async (e) => {
    e.preventDefault();
    setPinError('');
    if (!/^\d{4,6}$/.test(pinInput)) {
      setPinError('Enter a 4 to 6 digit PIN.');
      return;
    }
    setVerifying(true);
    try {
      if (notifPermission === 'default') {
        const perm = await requestKdsNotificationPermission();
        setNotifPermission(perm);
      }
      const res = await api.post('/kds/auth/verify-pin', { pin: pinInput, slug });
      const { token } = res.data.data;
      sessionStorage.setItem(KDS_TOKEN_KEY(slug), token);
      setKdsToken(token);
      setPinInput('');
    } catch (err) {
      setPinError(err.response?.data?.message || 'Incorrect PIN.');
    } finally {
      setVerifying(false);
    }
  };

  const handleLock = () => {
    sessionStorage.removeItem(KDS_TOKEN_KEY(slug));
    setKdsToken('');
    setUnlocked(false);
    navigate('/kds/pin');
  };

  if (notFoundError) {
    return (
      <div className="min-h-screen bg-[#080808] text-gray-200 flex items-center justify-center p-4">
        <div className="bg-[#0f0f0f] border border-red-500/20 rounded-3xl p-8 max-w-sm w-full text-center space-y-4">
          <AlertCircle size={40} className="mx-auto text-red-400" />
          <h2 className="text-xl font-serif font-black text-gray-100">KDS Unavailable</h2>
          <p className="text-xs text-gray-400">{notFoundError}</p>
          <button
            onClick={() => navigate('/kds/pin')}
            className="w-full py-2.5 bg-amber-500 text-black font-black text-xs uppercase rounded-xl cursor-pointer"
          >
            Go to KDS PIN Portal
          </button>
        </div>
      </div>
    );
  }

  // PIN Gate screen when direct-visiting /kds/<slug> without verified session
  if (!unlocked) {
    return (
      <div className="min-h-screen bg-[#080808] text-gray-200 flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-sm bg-[#0f0f0f] border border-amber-500/20 rounded-3xl p-6 sm:p-7 shadow-2xl space-y-5"
        >
          <div className="text-center">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 mb-3">
              <Lock size={22} />
            </div>
            <h1 className="text-xl font-serif font-black text-gray-100">
              {stationInfo ? `${stationInfo.name} KDS` : 'Loading KDS...'}
            </h1>
            <p className="text-xs text-gray-500 mt-1">Enter this display&apos;s PIN to view live tickets</p>
          </div>

          {notifPermission !== 'unsupported' && (
            <div className={`p-3 rounded-2xl border flex items-center justify-between gap-2 text-xs ${
              notifPermission === 'granted'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : notifPermission === 'denied'
                  ? 'bg-red-500/10 border-red-500/30 text-red-300'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
            }`}>
              <div className="flex items-center gap-2 min-w-0">
                {notifPermission === 'denied' ? <BellOff size={14} className="shrink-0" /> : <BellRing size={14} className="shrink-0" />}
                <span>
                  {notifPermission === 'granted'
                    ? 'Background Chrome alerts enabled.'
                    : notifPermission === 'denied'
                      ? 'Notifications blocked in browser.'
                      : 'Allow Chrome push notifications for new KOTs.'}
                </span>
              </div>
              {notifPermission === 'default' && (
                <button
                  type="button"
                  onClick={handleEnableNotifications}
                  className="px-2.5 py-1 rounded-lg bg-amber-500 text-black font-black text-[11px] shrink-0 cursor-pointer"
                >
                  Allow
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleVerifyStationPin} className="space-y-3.5">
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              autoFocus
              value={pinInput}
              onChange={(e) => { setPinError(''); setPinInput(e.target.value.replace(/\D/g, '')); }}
              placeholder="Enter PIN"
              className="w-full text-center tracking-[0.45em] text-xl font-mono font-black bg-[#161616] border border-white/10 focus:border-amber-500/60 rounded-xl py-3 px-4 text-amber-400 outline-none"
            />
            {pinError && (
              <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-xl p-2.5 flex items-center gap-1.5">
                <AlertCircle size={13} className="shrink-0" /> {pinError}
              </p>
            )}
            <button
              type="submit"
              disabled={verifying || pinInput.length < 4}
              className="w-full py-3 bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black text-xs uppercase tracking-wider rounded-xl flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              {verifying ? 'Verifying...' : 'Unlock Display'} <ArrowRight size={14} />
            </button>
            <button
              type="button"
              onClick={() => navigate('/kds/pin')}
              className="w-full py-2 text-xs text-gray-500 hover:text-gray-300 cursor-pointer"
            >
              Switch Station / PIN Portal
            </button>
          </form>
        </motion.div>
      </div>
    );
  }

  const badgeCls = COLOR_ACCENT[stationInfo?.color] || COLOR_ACCENT.amber;
  const FILTERS = ['all', 'received', 'accepted', 'preparing', 'ready'];
  const visibleKots = filter === 'all' ? kots : kots.filter((k) => k.status === filter);

  return (
    <div className="min-h-screen bg-[#080808] text-gray-200 p-4 sm:p-6">
      {/* Top KDS Header */}
      <div className="flex flex-wrap justify-between items-center gap-3 pb-4 mb-5 border-b border-white/5">
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${badgeCls}`}>
            <Monitor size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-serif font-black text-gray-100">
                {stationInfo?.name || slug}
              </h1>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                Live KDS
              </span>
            </div>
            <p className="text-[11px] text-gray-500">
              {stationInfo?.description || `Station route: /kds/${slug}`} · {kots.length} active tickets
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {notifPermission !== 'unsupported' && (
            <button
              type="button"
              onClick={handleEnableNotifications}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold uppercase tracking-wider border cursor-pointer transition-colors ${
                notifPermission === 'granted'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                  : notifPermission === 'denied'
                    ? 'bg-red-500/10 text-red-300 border-red-500/30'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/35 hover:bg-amber-500/25'
              }`}
              title="Browser push notifications for incoming KOTs"
            >
              {notifPermission === 'denied' ? <BellOff size={13} /> : <BellRing size={13} />}
              {notifPermission === 'granted' ? 'Alerts On' : notifPermission === 'denied' ? 'Alerts Blocked' : 'Enable Alerts'}
            </button>
          )}
          <button
            onClick={() => setShowHistory((h) => !h)}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider border cursor-pointer transition-colors ${
              showHistory ? 'bg-amber-500 text-black border-amber-500' : 'bg-[#121212] text-gray-300 border-white/10 hover:bg-white/5'
            }`}
          >
            <History size={14} /> {showHistory ? 'Live Tickets' : 'History'}
          </button>
          <button
            onClick={handleLock}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider bg-white/5 hover:bg-red-500/15 text-gray-300 hover:text-red-400 border border-white/10 cursor-pointer transition-colors"
          >
            <LogOut size={14} /> Lock / Switch
          </button>
        </div>
      </div>

      {!showHistory ? (
        <>
          {/* Status Filter Strip */}
          <div className="flex items-center gap-2 mb-5 overflow-x-auto pb-1">
            {FILTERS.map((f) => {
              const count = f === 'all' ? kots.length : kots.filter((k) => k.status === f).length;
              return (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider whitespace-nowrap cursor-pointer border transition-all ${
                    filter === f
                      ? 'bg-amber-500 text-black border-amber-500 font-black'
                      : 'bg-[#121212] border-white/5 text-gray-400 hover:text-gray-200'
                  }`}
                >
                  {f} ({count})
                </button>
              );
            })}
          </div>

          {visibleKots.length === 0 ? (
            <div className="py-24 text-center bg-[#0f0f0f] border border-white/5 rounded-3xl">
              <ChefHat size={44} className="mx-auto mb-3 text-gray-700" />
              <p className="text-gray-400 font-bold">All Caught Up</p>
              <p className="text-xs text-gray-600 mt-1">
                New orders with dishes assigned to {stationInfo?.name} will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              <AnimatePresence>
                {visibleKots.map((kot) => (
                  <StationKotCard
                    key={kot.id}
                    kot={kot}
                    slug={slug}
                    authHeader={authHeader}
                    onStatusUpdate={(id, status) => {
                      setKots((prev) =>
                        status === 'served'
                          ? prev.filter((k) => k.id !== id)
                          : prev.map((k) => (k.id === id ? { ...k, status } : k))
                      );
                    }}
                  />
                ))}
              </AnimatePresence>
            </div>
          )}
        </>
      ) : (
        /* Station History */
        <div className="bg-[#0f0f0f] border border-white/5 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left min-w-[600px]">
              <thead>
                <tr className="border-b border-white/5 bg-[#141414] text-[11px] text-gray-500 uppercase tracking-widest font-bold">
                  <th className="px-4 py-3.5">KOT #</th>
                  <th className="px-4 py-3.5">Table / Channel</th>
                  <th className="px-4 py-3.5">Items</th>
                  <th className="px-4 py-3.5">Completed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-xs">
                {historyKots.length === 0 ? (
                  <tr>
                    <td colSpan="4" className="px-4 py-12 text-center text-gray-600">
                      No completed KOT history for {stationInfo?.name}.
                    </td>
                  </tr>
                ) : (
                  historyKots.map((hk) => (
                    <tr key={hk.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3.5 font-mono font-bold text-amber-400">{hk.kot_number}</td>
                      <td className="px-4 py-3.5 text-gray-200 font-bold">
                        {hk.order_type === 'takeaway' ? 'Takeaway' : hk.order_type === 'delivery' ? 'Delivery' : hk.table_number || `Table ${hk.table_id}`}
                      </td>
                      <td className="px-4 py-3.5 text-gray-400">
                        {(hk.items || []).map((it) => `${it.quantity}× ${it.name}`).join(', ')}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-gray-500">{hk.updated_at}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default KdsDisplayPage;
