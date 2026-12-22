import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api';
import { motion } from 'framer-motion';
import { Monitor, Delete, ArrowRight, ShieldCheck, AlertCircle, Lock, BellRing, BellOff } from 'lucide-react';
import {
  getNotificationPermission,
  requestKdsNotificationPermission,
  ensureKdsServiceWorker
} from '../../utils/kdsNotifications';

export const KDS_TOKEN_KEY = (slug) => `kds_token_${slug}`;

const KdsPinPortal = () => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [kdsEnabled, setKdsEnabled] = useState(true);
  const [notifPermission, setNotifPermission] = useState(() => getNotificationPermission());
  const navigate = useNavigate();

  useEffect(() => {
    ensureKdsServiceWorker();
    api.get('/settings/billing-config').then(res => {
      if (res.data?.data?.features?.kds === false) {
        setKdsEnabled(false);
      }
    }).catch(() => {});
  }, []);

  const handleEnableNotifications = async () => {
    const next = await requestKdsNotificationPermission();
    setNotifPermission(next);
  };

  const appendDigit = (d) => {
    setError('');
    setPin((prev) => (prev.length < 6 ? `${prev}${d}` : prev));
  };

  const backspace = () => {
    setError('');
    setPin((prev) => prev.slice(0, -1));
  };

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    if (!/^\d{4,6}$/.test(pin)) {
      setError('Enter a 4 to 6 digit KDS PIN.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      if (notifPermission === 'default') {
        const perm = await requestKdsNotificationPermission();
        setNotifPermission(perm);
      }
      const res = await api.post('/kds/auth/verify-pin', { pin });
      const { token, station } = res.data.data;
      sessionStorage.setItem(KDS_TOKEN_KEY(station.slug), token);
      navigate(`/kds/${station.slug}`, { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || 'Invalid KDS PIN.');
    } finally {
      setLoading(false);
    }
  };

  if (!kdsEnabled) {
    return (
      <div className="min-h-screen bg-[#080808] text-gray-200 flex items-center justify-center p-4 text-center">
        <div className="max-w-sm w-full bg-[#0f0f0f] border border-white/10 rounded-3xl p-8 space-y-3 shadow-2xl">
          <Lock size={28} className="mx-auto text-violet-400" />
          <h1 className="text-xl font-serif font-black text-white">KDS Portal Disabled</h1>
          <p className="text-xs text-gray-400 leading-relaxed">
            Multi-KDS displays are currently disabled in the store plan by Super Admin.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#080808] text-gray-200 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-sm bg-[#0f0f0f] border border-amber-500/20 rounded-3xl p-6 sm:p-7 shadow-[0_0_50px_rgba(0,0,0,0.85)]"
      >
        <div className="text-center mb-6">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-amber-500 to-amber-700 flex items-center justify-center shadow-[0_0_25px_rgba(245,158,11,0.3)] mb-3">
            <Monitor size={26} className="text-black" strokeWidth={2.5} />
          </div>
          <h1 className="text-2xl font-serif font-black bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-600 bg-clip-text text-transparent">
            Kitchen Display Access
          </h1>
          <p className="text-xs text-gray-500 mt-1 flex items-center justify-center gap-1.5">
            <ShieldCheck size={13} className="text-emerald-400" />
            Enter station PIN to launch your KDS screen
          </p>
        </div>

        {/* Browser Push Notification Permission Prompt */}
        {notifPermission !== 'unsupported' && (
          <div className={`mb-4 p-3 rounded-2xl border flex items-center justify-between gap-2.5 text-xs ${
            notifPermission === 'granted'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : notifPermission === 'denied'
                ? 'bg-red-500/10 border-red-500/30 text-red-300'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
          }`}>
            <div className="flex items-center gap-2 min-w-0">
              {notifPermission === 'denied' ? <BellOff size={15} className="shrink-0" /> : <BellRing size={15} className="shrink-0" />}
              <span className="leading-snug">
                {notifPermission === 'granted'
                  ? 'Browser alerts active — new KOTs notify even in background.'
                  : notifPermission === 'denied'
                    ? 'Notifications blocked in browser settings. Enable to get alerts.'
                    : 'Allow browser notifications so new KOTs alert you anytime.'}
              </span>
            </div>
            {notifPermission === 'default' && (
              <button
                type="button"
                onClick={handleEnableNotifications}
                className="px-2.5 py-1.5 rounded-xl bg-amber-500 text-black font-black text-[11px] shrink-0 cursor-pointer hover:bg-amber-400"
              >
                Allow
              </button>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            autoFocus
            value={pin}
            onChange={(e) => {
              setError('');
              setPin(e.target.value.replace(/\D/g, ''));
            }}
            placeholder="••••"
            className="w-full text-center tracking-[0.55em] text-2xl font-mono font-black bg-[#161616] border border-white/10 focus:border-amber-500/60 rounded-2xl py-3.5 px-4 text-amber-400 outline-none"
          />

          {/* Touch Keypad for Kitchen Tablets */}
          <div className="grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => appendDigit(digit)}
                className="py-3.5 rounded-xl bg-[#161616] hover:bg-white/10 active:scale-95 border border-white/5 text-lg font-mono font-bold text-gray-100 transition-all cursor-pointer"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              onClick={() => { setPin(''); setError(''); }}
              className="py-3.5 rounded-xl bg-[#161616] hover:bg-white/10 border border-white/5 text-xs font-bold uppercase text-gray-400 cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => appendDigit('0')}
              className="py-3.5 rounded-xl bg-[#161616] hover:bg-white/10 active:scale-95 border border-white/5 text-lg font-mono font-bold text-gray-100 transition-all cursor-pointer"
            >
              0
            </button>
            <button
              type="button"
              onClick={backspace}
              className="py-3.5 rounded-xl bg-[#161616] hover:bg-white/10 border border-white/5 flex items-center justify-center text-gray-400 cursor-pointer"
              title="Backspace"
            >
              <Delete size={18} />
            </button>
          </div>

          {error && (
            <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-xl p-2.5 flex items-center gap-1.5">
              <AlertCircle size={14} className="shrink-0" /> {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading || pin.length < 4}
            className="w-full py-3.5 bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-black font-black text-xs uppercase tracking-widest rounded-2xl shadow-[0_0_20px_rgba(245,158,11,0.25)] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
          >
            {loading ? 'Verifying PIN...' : 'Unlock & Open KDS'}
            <ArrowRight size={15} />
          </button>
        </form>
      </motion.div>
    </div>
  );
};

export default KdsPinPortal;
