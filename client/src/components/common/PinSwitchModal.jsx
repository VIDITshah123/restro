import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { KeyRound, X, Delete, Loader2, ShieldAlert } from 'lucide-react';
import api from '../../api';
import { useAuthStore } from '../../store';

const PinSwitchModal = ({ isOpen, onClose }) => {
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { login } = useAuthStore();
  const navigate = useNavigate();

  useEffect(() => {
    if (isOpen) {
      setPin('');
      setError('');
      setLoading(false);
    }
  }, [isOpen]);

  const submitPin = async (pinValue) => {
    if (pinValue.length !== 4 || loading) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.post('/auth/pin-switch', { pin: pinValue });
      const { token, role, name, email, permissions, waiterId } = res.data.data;
      login(token, role, name || email, permissions, waiterId);
      onClose();
      if (role === 'waiter') {
        navigate('/waiter');
      } else {
        navigate('/admin/tables');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Invalid 4-digit PIN.');
      setPin('');
    } finally {
      setLoading(false);
    }
  };

  const handleDigit = (digit) => {
    if (loading || pin.length >= 4) return;
    const next = pin + digit;
    setPin(next);
    setError('');
    if (next.length === 4) {
      submitPin(next);
    }
  };

  const handleBackspace = () => {
    if (loading) return;
    setPin(prev => prev.slice(0, -1));
    setError('');
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key >= '0' && e.key <= '9') {
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        handleBackspace();
      } else if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/85 backdrop-blur-md z-[120] flex items-center justify-center p-4"
        onClick={onClose}
      >
        <motion.div
          initial={{ scale: 0.94, y: 15 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.94, y: 15 }}
          className="bg-[#0f0f0f] border border-amber-500/30 rounded-3xl p-6 w-full max-w-xs shadow-2xl"
          onClick={e => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
                <KeyRound size={16} className="text-amber-400" />
              </div>
              <div>
                <h2 className="text-sm font-serif font-black text-white">Quick Staff Switch</h2>
                <p className="text-[10px] text-gray-500 uppercase tracking-widest">Enter 4-Digit PIN</p>
              </div>
            </div>
            <button onClick={onClose} className="p-1.5 rounded-lg text-gray-500 hover:text-gray-200 hover:bg-white/5 cursor-pointer">
              <X size={16} />
            </button>
          </div>

          {/* PIN Dots */}
          <div className="flex justify-center gap-4 my-5">
            {[0, 1, 2, 3].map(idx => (
              <div
                key={idx}
                className={`w-4 h-4 rounded-full border-2 transition-all ${
                  pin.length > idx
                    ? 'bg-amber-400 border-amber-400 scale-110 shadow-[0_0_10px_rgba(251,191,36,0.6)]'
                    : 'border-white/20 bg-white/5'
                }`}
              />
            ))}
          </div>

          {error && (
            <div className="mb-4 flex items-center gap-2 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2">
              <ShieldAlert size={13} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="py-12 flex flex-col items-center gap-2 text-amber-400">
              <Loader2 size={28} className="animate-spin" />
              <span className="text-xs font-bold uppercase tracking-widest">Switching Shift...</span>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleDigit(d)}
                  className="py-3.5 rounded-2xl bg-[#181818] hover:bg-amber-500/20 border border-white/10 hover:border-amber-500/40 text-lg font-black text-gray-100 transition-all active:scale-95 cursor-pointer"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPin('')}
                className="py-3.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/5 text-xs font-bold text-gray-400 uppercase cursor-pointer"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => handleDigit('0')}
                className="py-3.5 rounded-2xl bg-[#181818] hover:bg-amber-500/20 border border-white/10 hover:border-amber-500/40 text-lg font-black text-gray-100 transition-all active:scale-95 cursor-pointer"
              >
                0
              </button>
              <button
                type="button"
                onClick={handleBackspace}
                className="py-3.5 rounded-2xl bg-white/5 hover:bg-red-500/10 border border-white/5 text-gray-400 hover:text-red-400 flex items-center justify-center cursor-pointer"
                aria-label="Backspace"
              >
                <Delete size={18} />
              </button>
            </div>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default PinSwitchModal;
