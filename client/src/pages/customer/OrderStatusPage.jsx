import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useOrderStatusSocket } from '../../hooks/useSocket';
import { useOrderStore } from '../../store';
import api from '../../api';
import { motion, AnimatePresence } from 'framer-motion';
import { toIST } from '../../lib/utils';
import { ArrowLeft, ChefHat, UtensilsCrossed, CheckCircle, Clock, Bike, Receipt, ShoppingBag, Star, ExternalLink, X } from 'lucide-react';
import { io } from 'socket.io-client';
import { getMenuTheme } from '../../utils/menuThemes';

const STATUS_STEPS = [
  { key: 'received',  label: 'Order Placed',    desc: 'Sent to kitchen',              icon: ShoppingBag },
  { key: 'accepted',  label: 'Chef Accepted',   desc: 'Kitchen acknowledged order',   icon: ChefHat },
  { key: 'preparing', label: 'Preparing',       desc: 'Your food is being crafted…',  icon: UtensilsCrossed },
  { key: 'ready',     label: 'Ready to Serve',  desc: 'On its way to your table!',    icon: Bike },
  { key: 'served',    label: 'Served',          desc: 'Enjoy your meal! 🎉',          icon: CheckCircle },
];

const OrderStatusPage = () => {
  const { orderId } = useParams();
  const navigate = useNavigate();
  useOrderStatusSocket(orderId);
  const { currentOrder } = useOrderStore();
  const [orderDetails, setOrderDetails] = useState(null);
  const [billRequested, setBillRequested] = useState(false);
  const [showBillReviewModal, setShowBillReviewModal] = useState(false);
  const [restaurantName, setRestaurantName] = useState('');
  const [googleReviewUrl, setGoogleReviewUrl] = useState('');
  const [menuThemeKey, setMenuThemeKey] = useState('midnight_gold');
  const [customThemes, setCustomThemes] = useState([]);
  const [presetOverrides, setPresetOverrides] = useState({});

  useEffect(() => {
    const fetchOrderAndTheme = async () => {
      try {
        const [res, cfgRes] = await Promise.all([
          api.get(`/orders/${orderId}`),
          api.get('/settings/billing-config').catch(() => null)
        ]);
        setOrderDetails(res.data.data);
        const cfg = cfgRes?.data?.data;
        if (cfg?.menuTheme) setMenuThemeKey(cfg.menuTheme);
        if (Array.isArray(cfg?.customThemes)) setCustomThemes(cfg.customThemes);
        if (cfg?.presetOverrides) setPresetOverrides(cfg.presetOverrides);
        if (cfg?.restaurantName) setRestaurantName(cfg.restaurantName);
        if (cfg?.googleReviewUrl !== undefined) setGoogleReviewUrl(cfg.googleReviewUrl || '');
      } catch (err) {
        console.error(err);
      }
    };
    fetchOrderAndTheme();

    const SOCKET_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
    const socket = io(`${SOCKET_URL}/customer`);
    const applyThemePayload = (payload) => {
      if (payload?.menuTheme) setMenuThemeKey(payload.menuTheme);
      if (Array.isArray(payload?.customThemes)) setCustomThemes(payload.customThemes);
      if (payload?.presetOverrides) setPresetOverrides(payload.presetOverrides);
      if (payload?.restaurantName) setRestaurantName(payload.restaurantName);
      if (payload?.googleReviewUrl !== undefined) setGoogleReviewUrl(payload.googleReviewUrl || '');
    };
    socket.on('settings:restaurantUpdated', applyThemePayload);
    socket.on('settings:billingUpdated', applyThemePayload);
    return () => socket.disconnect();
  }, [orderId]);

  const theme = getMenuTheme(menuThemeKey, customThemes, presetOverrides);
  const s = theme.styles || {};

  if (!orderDetails) return (
    <div className={`min-h-screen flex flex-col items-center justify-center font-sans ${theme.pageBg}`} style={s.pageStyle}>
      <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}>
        <Clock size={40} className={`opacity-50 ${theme.priceText}`} style={s.priceStyle} />
      </motion.div>
      <p className={`mt-4 text-sm uppercase tracking-widest ${theme.cardMuted}`} style={s.cardMutedStyle}>Loading status…</p>
    </div>
  );

  const activeStatus = currentOrder?.status || orderDetails.kot_status || orderDetails.status;
  const activeIndex = STATUS_STEPS.findIndex(s => s.key === activeStatus);

  const handleRequestBill = async () => {
    try {
      const res = await api.post(`/orders/${orderId}/request-bill`);
      if (res?.data?.data?.googleReviewUrl !== undefined) {
        setGoogleReviewUrl(res.data.data.googleReviewUrl || '');
      }
      if (res?.data?.data?.restaurantName) {
        setRestaurantName(res.data.data.restaurantName);
      }
      setBillRequested(true);
      setShowBillReviewModal(true);
    } catch (error) {
      alert('Failed to request bill.');
    }
  };

  const resolveCustomerReviewLink = () => {
    const raw = String(googleReviewUrl || '').trim();
    if (raw && !raw.includes('your-restaurant-review-link')) {
      return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    }
    const queryName = String(restaurantName || 'restaurant').trim();
    return `https://www.google.com/search?q=${encodeURIComponent(`${queryName} review`)}`;
  };

  // Ambient glow color per status
  const glowColors = {
    received:  'rgba(59,130,246,0.15)',
    accepted:  'rgba(168,85,247,0.15)',
    preparing: 'rgba(251,191,36,0.15)',
    ready:     'rgba(249,115,22,0.2)',
    served:    'rgba(34,197,94,0.15)',
  };
  const activeGlow = glowColors[activeStatus] || 'rgba(251,191,36,0.1)';

  return (
    <div className={`min-h-screen pb-32 font-sans transition-colors duration-300 ${theme.pageBg}`} style={s.pageStyle}>

      {/* Header */}
      <header className={`sticky top-0 backdrop-blur-xl border-b z-50 px-5 py-4 flex items-center justify-between ${theme.headerBg}`} style={s.headerStyle}>
        <motion.button
          whileTap={{ scale: 0.9 }}
          onClick={() => navigate(`/menu/${orderDetails.table_id}`)}
          className={`p-2.5 rounded-full border transition-all cursor-pointer ${theme.secondaryCta}`}
          style={s.secondaryCtaStyle}
        >
          <ArrowLeft size={20} strokeWidth={1.5} />
        </motion.button>
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="text-center">
          <h1 className={`text-xl font-serif font-black tracking-tight ${theme.brandTitle}`} style={s.brandStyle}>
            Track Order
          </h1>
          <p className={`text-xs uppercase tracking-widest mt-0.5 font-medium ${theme.subAccentText}`} style={s.subAccentStyle}>
            Order #{orderId}
          </p>
        </motion.div>
        <div className="w-10" />
      </header>

      <div className="px-5 pt-8 space-y-6 max-w-md mx-auto">

        {/* Live Status Hero Card */}
        <motion.div
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}
          className={`relative rounded-3xl border overflow-hidden ${theme.cardBg}`}
          style={s.cardStyle}
        >
          <div className="px-6 py-8 text-center">
            {activeIndex >= 0 && (() => {
              const ActiveIcon = STATUS_STEPS[activeIndex].icon;
              return (
                <motion.div
                  key={activeStatus}
                  initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 250, damping: 18 }}
                  className="flex flex-col items-center"
                >
                  <div className={`w-24 h-24 rounded-full border flex items-center justify-center mb-5 ${theme.modalSurface}`} style={s.modalSurfaceStyle}>
                    <ActiveIcon size={44} className={theme.priceText} style={s.priceStyle} strokeWidth={1.2} />
                  </div>
                  <h2 className={`text-3xl font-serif font-black tracking-wide mb-1 ${theme.cardText}`} style={s.cardTextStyle}>
                    {STATUS_STEPS[activeIndex].label}
                  </h2>
                  <p className={`text-sm font-medium ${theme.cardMuted}`} style={s.cardMutedStyle}>
                    {STATUS_STEPS[activeIndex].desc}
                  </p>
                </motion.div>
              );
            })()}
          </div>

          {/* Progress Bar */}
          <div className="px-6 pb-6">
            <div className="flex gap-1.5">
              {STATUS_STEPS.map((_, i) => (
                <motion.div
                  key={i}
                  initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ delay: i * 0.1 }}
                  className={`h-1.5 flex-1 rounded-full origin-left transition-all duration-700 ${
                    i <= activeIndex ? 'bg-amber-500' : 'bg-current/15'
                  }`}
                  style={i <= activeIndex && s.primaryCtaStyle ? { backgroundColor: s.primaryCtaStyle.backgroundColor } : undefined}
                />
              ))}
            </div>
            <div className={`flex justify-between text-[10px] mt-2 uppercase tracking-widest px-0.5 ${theme.cardMuted}`} style={s.cardMutedStyle}>
              <span>Placed</span>
              <span>Served</span>
            </div>
          </div>
        </motion.div>

        {/* Steps Timeline */}
        <motion.div
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}
          className={`rounded-2xl border p-6 ${theme.cardBg}`}
          style={s.cardStyle}
        >
          <h3 className={`font-serif font-bold text-xs uppercase tracking-widest mb-5 ${theme.cardMuted}`} style={s.cardMutedStyle}>Kitchen Journey</h3>
          <div className="space-y-0">
            {STATUS_STEPS.map((step, index) => {
              const isCompleted = index <= activeIndex;
              const isActive = index === activeIndex;
              const StepIcon = step.icon;

              return (
                <div key={step.key} className="flex items-start gap-4 relative">
                  {index < STATUS_STEPS.length - 1 && (
                    <div
                      className={`absolute left-[17px] top-9 w-[2px] h-[calc(100%+4px)] transition-all duration-700 ${
                        index < activeIndex ? 'bg-amber-500/50' : 'bg-current/10'
                      }`}
                    />
                  )}

                  <motion.div
                    className={`relative w-9 h-9 rounded-full shrink-0 flex items-center justify-center z-10 border transition-all duration-500 ${
                      isCompleted ? theme.modalSelected : theme.modalSurface
                    }`}
                    style={isCompleted ? s.modalSelectedStyle : s.modalSurfaceStyle}
                  >
                    <StepIcon size={16} className={isCompleted ? theme.priceText : theme.cardMuted} style={isCompleted ? s.priceStyle : s.cardMutedStyle} strokeWidth={1.5} />
                  </motion.div>

                  <div className={`pb-7 transition-all duration-500 ${isActive ? 'opacity-100' : isCompleted ? 'opacity-75' : 'opacity-35'}`}>
                    <h4 className={`font-bold text-base leading-tight ${isActive ? theme.priceText : theme.cardText}`} style={isActive ? s.priceStyle : s.cardTextStyle}>
                      {step.label}
                    </h4>
                    <p className={`text-xs mt-0.5 font-medium ${theme.cardMuted}`} style={s.cardMutedStyle}>{step.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </motion.div>

        {/* Order Summary */}
        <motion.div
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }}
          className={`rounded-2xl border p-6 ${theme.cardBg}`}
          style={s.cardStyle}
        >
          <h3 className={`font-serif font-bold text-xs uppercase tracking-widest mb-5 ${theme.cardMuted}`} style={s.cardMutedStyle}>Your Order</h3>
          <div className="space-y-3">
            {orderDetails.items.map((item, idx) => (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.3 + idx * 0.05 }}
                className="flex justify-between items-center text-sm py-1"
              >
                <div className="flex items-center gap-2">
                  <span className={`w-6 h-6 rounded-full border flex items-center justify-center text-xs font-black shrink-0 ${theme.modalSelected}`} style={s.modalSelectedStyle}>
                    {item.quantity}
                  </span>
                  <span className={`font-medium ${theme.cardText}`} style={s.cardTextStyle}>{item.name}</span>
                </div>
                <span className={`font-black ${theme.priceText}`} style={s.priceStyle}>₹{item.price * item.quantity}</span>
              </motion.div>
            ))}
          </div>
          <div className="border-t border-current/10 mt-5 pt-5 flex justify-between items-center">
            <span className={`font-serif tracking-wider text-sm ${theme.cardMuted}`} style={s.cardMutedStyle}>Total</span>
            <span className={`text-2xl font-black ${theme.priceText}`} style={s.priceStyle}>₹{orderDetails.total_amount}</span>
          </div>
        </motion.div>

      </div>

      {/* Bottom Sticky Footer */}
      <motion.div
        initial={{ y: 100 }} animate={{ y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        className={`fixed bottom-0 left-0 right-0 backdrop-blur-xl border-t px-5 py-4 flex gap-3 shadow-[0_-10px_40px_rgba(0,0,0,0.3)] z-50 ${theme.headerBg}`}
        style={s.headerStyle}
      >
        <button
          onClick={() => navigate(`/menu/${orderDetails.table_id}`)}
          className={`w-1/3 border font-bold py-4 rounded-xl text-sm flex items-center justify-center transition-all uppercase tracking-wider cursor-pointer ${theme.secondaryCta}`}
          style={s.secondaryCtaStyle}
        >
          Menu
        </button>
        <AnimatePresence mode="wait">
          {billRequested ? (
            <motion.a
              key="requested"
              href={resolveCustomerReviewLink()}
              target="_blank"
              rel="noopener noreferrer"
              initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
              className={`flex-1 font-black py-4 rounded-xl text-sm flex items-center justify-center gap-2 uppercase tracking-wider ${theme.primaryCta}`}
              style={s.primaryCtaStyle}
            >
              <Star size={16} className="fill-current" /> Leave Rating <ExternalLink size={14} />
            </motion.a>
          ) : (
            <motion.button
              key="request"
              whileTap={{ scale: 0.98 }}
              onClick={handleRequestBill}
              disabled={activeStatus !== 'served'}
              className={`flex-1 font-black py-4 rounded-xl text-sm flex items-center justify-center gap-2 transition-all uppercase tracking-wider ${
                activeStatus !== 'served'
                  ? 'opacity-40 border border-current/15 cursor-not-allowed'
                  : `${theme.primaryCta} cursor-pointer`
              }`}
              style={activeStatus === 'served' ? s.primaryCtaStyle : undefined}
            >
              <Receipt size={16} /> Request Bill
            </motion.button>
          )}
        </AnimatePresence>
      </motion.div>

      {/* Bill Requested + Leave a Rating Modal */}
      <AnimatePresence>
        {showBillReviewModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/75 z-[110] flex items-end sm:items-center justify-center backdrop-blur-sm p-0 sm:p-4"
            onClick={() => setShowBillReviewModal(false)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 25 }}
              onClick={e => e.stopPropagation()}
              className={`w-full sm:max-w-md sm:rounded-3xl rounded-t-3xl border p-7 sm:p-8 text-center space-y-5 shadow-2xl relative ${theme.modalBg}`}
              style={s.modalStyle}
            >
              <button
                type="button"
                onClick={() => setShowBillReviewModal(false)}
                className={`absolute top-4 right-4 rounded-full p-2 border cursor-pointer ${theme.secondaryCta}`}
                style={s.secondaryCtaStyle}
              >
                <X size={16} />
              </button>

              <div>
                <CheckCircle size={52} className={`mx-auto mb-3 ${theme.priceText}`} style={s.priceStyle} />
                <h3 className={`text-2xl font-serif font-black tracking-wide ${theme.priceText}`} style={s.priceStyle}>Bill Requested!</h3>
                <p className={`mt-2 text-sm ${theme.cardMuted}`} style={s.cardMutedStyle}>A staff member will bring your bill to your table shortly.</p>
              </div>

              <div className={`rounded-2xl border p-5 space-y-3 ${theme.modalSurface}`} style={s.modalSurfaceStyle}>
                <div className="flex items-center justify-center gap-1 text-amber-400">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star key={n} size={18} className="fill-amber-400 text-amber-400" />
                  ))}
                </div>
                <div>
                  <h4 className="font-serif font-black text-base">Hope you loved our food!</h4>
                  <p className={`text-xs mt-1 leading-relaxed ${theme.cardMuted}`} style={s.cardMutedStyle}>
                    Enjoyed your meal{restaurantName ? ` at ${restaurantName}` : ''}? Leave us a quick rating in your browser!
                  </p>
                </div>
                <a
                  href={resolveCustomerReviewLink()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`w-full font-black py-3.5 px-4 rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm uppercase tracking-wider transition-all hover:scale-[1.01] ${theme.primaryCta}`}
                  style={s.primaryCtaStyle}
                >
                  <Star size={16} className="fill-current" />
                  <span>Give Us a Rating</span>
                  <ExternalLink size={14} />
                </a>
              </div>

              <button
                type="button"
                onClick={() => setShowBillReviewModal(false)}
                className={`w-full py-3 rounded-xl border font-bold text-xs uppercase tracking-wider cursor-pointer ${theme.secondaryCta}`}
                style={s.secondaryCtaStyle}
              >
                Close
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
};

export default OrderStatusPage;
