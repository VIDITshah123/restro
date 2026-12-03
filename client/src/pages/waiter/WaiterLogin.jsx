import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Eye, EyeOff, Loader2, UtensilsCrossed, KeyRound, Lock } from 'lucide-react';
import api from '../../api';
import { useAuthStore } from '../../store';
import PinSwitchModal from '../../components/common/PinSwitchModal';

const WaiterLogin = () => {
  const navigate = useNavigate();
  const { login } = useAuthStore();
  const [form, setForm] = useState({ userid: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showPinLogin, setShowPinLogin] = useState(false);
  const [waiterEnabled, setWaiterEnabled] = useState(true);
  const googleBtnRef = useRef(null);
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

  useEffect(() => {
    api.get('/settings/billing-config').then(res => {
      if (res.data?.data?.features?.waiterPortal === false) {
        setWaiterEnabled(false);
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!googleClientId || !googleBtnRef.current) return;
    const renderGoogle = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (response) => {
          setError('');
          setLoading(true);
          try {
            const res = await api.post('/auth/waiter-google', { credential: response.credential });
            const { token, role, name, email, permissions, waiterId } = res.data.data;
            login(token, role, name || email, permissions, waiterId);
            navigate('/waiter');
          } catch (err) {
            setError(err.response?.data?.message || 'Google Sign-In failed. Contact Admin.');
          } finally {
            setLoading(false);
          }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        width: 318,
      });
    };

    if (window.google?.accounts?.id) {
      renderGoogle();
    } else {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = renderGoogle;
      document.body.appendChild(script);
    }
  }, [googleClientId, login, navigate]);

  // User ID / Password login
  const handleIdPassSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await api.post('/auth/waiter-login', form);
      const { token, role, name, email, permissions, waiterId } = res.data.data;
      login(token, role, name, permissions, waiterId);
      navigate('/waiter');
    } catch (err) {
      setError(err.response?.data?.message || 'Invalid credentials. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (!waiterEnabled) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-gray-200 flex items-center justify-center p-4 text-center">
        <div className="max-w-sm w-full bg-[#0f0f0f] border border-white/10 rounded-3xl p-8 space-y-3 shadow-2xl">
          <Lock size={28} className="mx-auto text-violet-400" />
          <h1 className="text-xl font-serif font-black text-white">Waiter Portal Disabled</h1>
          <p className="text-xs text-gray-400 leading-relaxed">
            The Waiter Terminal is currently disabled in the store plan by Super Admin.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center p-4 relative overflow-hidden">
      {/* Background glow */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] rounded-full bg-amber-500/5 blur-[120px]" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 30, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 22 }}
        className="w-full max-w-sm relative"
      >
        {/* Card */}
        <div className="bg-[#0f0f0f] border border-white/10 rounded-3xl shadow-[0_0_60px_rgba(0,0,0,0.8)] overflow-hidden">

          {/* Header band */}
          <div className="bg-gradient-to-r from-amber-600/20 to-amber-500/5 border-b border-amber-500/10 px-8 py-8 text-center">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-500 to-amber-700 flex items-center justify-center mx-auto mb-4 shadow-[0_0_20px_rgba(245,158,11,0.3)]">
              <UtensilsCrossed size={26} className="text-black" strokeWidth={2} />
            </div>
            <h1 className="text-2xl font-serif font-black bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-600 bg-clip-text text-transparent tracking-tight">
              Yummy Bites
            </h1>
            <p className="text-gray-400 text-xs mt-1 uppercase tracking-widest font-medium">Waiter Station Portal</p>
          </div>

          <div className="px-8 py-7 space-y-5">
            <button
              type="button"
              onClick={() => setShowPinLogin(true)}
              className="w-full flex items-center justify-center gap-2 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 font-bold py-3 px-4 rounded-xl text-xs uppercase tracking-wider transition-all cursor-pointer"
            >
              <KeyRound size={15} />
              Quick Login with 4-Digit PIN
            </button>

            {googleClientId ? (
              <div className="flex flex-col items-center">
                <div ref={googleBtnRef} className="min-h-[42px] flex items-center justify-center" />
              </div>
            ) : (
              <p className="text-[11px] text-center text-gray-500">
                Google Sign-In requires <code className="text-amber-400">VITE_GOOGLE_CLIENT_ID</code>.
              </p>
            )}

            <div className="relative flex items-center justify-center">
              <div className="border-t border-white/10 w-full" />
              <span className="bg-[#0f0f0f] px-3 text-[10px] uppercase tracking-widest text-gray-600 font-semibold shrink-0">
                Or User ID & Password
              </span>
            </div>

            <form onSubmit={handleIdPassSubmit} className="space-y-4">
              <div>
                <label className="block text-xs text-gray-400 uppercase tracking-widest font-bold mb-2">User ID or Email</label>
                <input
                  type="text"
                  value={form.userid}
                  onChange={e => setForm({ ...form, userid: e.target.value })}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-gray-200 focus:outline-none focus:ring-1 focus:ring-amber-500/50 focus:border-amber-500/50 transition-all placeholder:text-gray-600"
                  placeholder="e.g. shahvidit15 or waiter@gmail.com"
                  required
                />
              </div>

              <div>
                <label className="block text-xs text-gray-400 uppercase tracking-widest font-bold mb-2">Password</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={form.password}
                    onChange={e => setForm({ ...form, password: e.target.value })}
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 pr-11 text-sm text-gray-200 focus:outline-none focus:ring-1 focus:ring-amber-500/50 focus:border-amber-500/50 transition-all placeholder:text-gray-600"
                    placeholder="••••••••"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300 transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              {error && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
                  className="flex items-start gap-2 bg-red-500/10 border border-red-500/20 text-red-400 text-xs rounded-xl px-4 py-3"
                >
                  <span className="mt-0.5 shrink-0">⚠</span>
                  <span>{error}</span>
                </motion.div>
              )}

              <motion.button
                type="submit"
                disabled={loading}
                whileTap={{ scale: 0.98 }}
                className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black py-3 rounded-xl uppercase tracking-wider text-xs shadow-[0_0_15px_rgba(245,158,11,0.25)] transition-all disabled:opacity-60 cursor-pointer"
              >
                {loading ? <><Loader2 size={16} className="animate-spin" /> Signing In...</> : 'Sign In with ID'}
              </motion.button>
            </form>
          </div>
        </div>

        <p className="text-center text-gray-700 text-xs mt-5 uppercase tracking-widest">
          Waiter Staff Access · Yummy Bites
        </p>
      </motion.div>
      <PinSwitchModal isOpen={showPinLogin} onClose={() => setShowPinLogin(false)} />
    </div>
  );
};

export default WaiterLogin;
