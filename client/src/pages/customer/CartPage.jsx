import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCartStore, useSessionStore, useOrderStore } from '../../store';
import api from '../../api';
import { ArrowLeft, Plus, Minus, Trash2, ShoppingBag, ChefHat } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { io } from 'socket.io-client';
import { getMenuTheme } from '../../utils/menuThemes';
import { getDishSizes, getDisplayBasePrice } from '../../utils/menuCustomization';
import DishCustomizationModal from '../../components/customer/DishCustomizationModal';

const CartPage = () => {
  const navigate = useNavigate();
  const { items, addItem, updateQuantity, removeItem, removeNonVegItems, removeMissingItems, getTotal, clearCart } = useCartStore();
  const { tableId, tableNumber, setTable, clearTable } = useSessionStore();
  const { setOrder } = useOrderStore();
  const [upsells, setUpsells] = useState([]);
  const [pureVeg, setPureVeg] = useState(false);
  const [menuThemeKey, setMenuThemeKey] = useState('midnight_gold');
  const [customThemes, setCustomThemes] = useState([]);
  const [presetOverrides, setPresetOverrides] = useState({});
  const [storeClosed, setStoreClosed] = useState(false);
  const [customizingUpsell, setCustomizingUpsell] = useState(null);
  const [qrMenuEnabled, setQrMenuEnabled] = useState(true);
  const [removedNonVegNotice, setRemovedNonVegNotice] = useState(false);
  const [removedStaleNotice, setRemovedStaleNotice] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const syncPureVegAndUpsells = useCallback(async (overridePureVeg = null) => {
    try {
      const [cfgRes, menuRes, tablesRes] = await Promise.all([
        api.get('/settings/billing-config').catch(() => null),
        api.get('/menu').catch(() => null),
        api.get('/tables').catch(() => null)
      ]);
      const cfg = cfgRes?.data?.data || {};
      if (cfg.menuTheme) setMenuThemeKey(cfg.menuTheme);
      if (Array.isArray(cfg.customThemes)) setCustomThemes(cfg.customThemes);
      if (cfg.presetOverrides) setPresetOverrides(cfg.presetOverrides);
      if (cfg.storeClosed !== undefined) setStoreClosed(Boolean(cfg.storeClosed));
      const nextPureVeg = overridePureVeg !== null
        ? Boolean(overridePureVeg)
        : Boolean(cfg.pureVeg || menuRes?.data?.pureVeg);
      if (cfg.features?.qrMenu !== undefined) {
        setQrMenuEnabled(cfg.features.qrMenu !== false);
      }
      setPureVeg(nextPureVeg);

      // Validate and auto-heal stored dining table if it was deleted & recreated
      const activeTables = (tablesRes?.data?.data || []).filter(t => t.id !== 9991 && t.id !== 9992);
      if (activeTables.length > 0 && tableId) {
        const directMatch = activeTables.find(t => String(t.id) === String(tableId));
        if (!directMatch) {
          const normCur = String(tableNumber || tableId || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          const healed = activeTables.find(t =>
            String(t.table_number || '').toLowerCase().replace(/[^a-z0-9]/g, '') === normCur ||
            String(t.slug || '').toLowerCase().replace(/[^a-z0-9]/g, '') === normCur
          ) || activeTables[0];
          const primaryId = healed.merged_with_id || healed.id;
          const primaryT = healed.merged_with_id ? activeTables.find(x => x.id === healed.merged_with_id) : healed;
          setTable(primaryId, primaryT ? primaryT.table_number : healed.table_number);
        }
      } else if (tablesRes && activeTables.length === 0) {
        clearTable();
      }

      // Prune outdated/deleted menu items from stale persisted cart
      const liveMenu = menuRes?.data?.data || [];
      if (liveMenu.length > 0) {
        const liveIds = new Set(liveMenu.map(m => Number(m.id)));
        const curCart = useCartStore.getState().items || [];
        if (curCart.some(i => !liveIds.has(Number(i.menuItemId)))) {
          removeMissingItems([...liveIds]);
          setRemovedStaleNotice(true);
        }
      }

      if (nextPureVeg) {
        const curItems = useCartStore.getState().items || [];
        if (curItems.some(i => i.is_veg === 0 || i.is_veg === false)) {
          removeNonVegItems();
          setRemovedNonVegNotice(true);
        }
      }

      const curValidItems = useCartStore.getState().items || [];
      if (curValidItems.length === 0) {
        setUpsells([]);
        return;
      }

      const itemIds = curValidItems.map(i => i.menuItemId).join(',');
      const res = await api.get(`/ai/frequently-with?items=${itemIds}`);
      const suggestions = res.data?.suggestions || [];
      const suggested = liveMenu.filter(
        m => suggestions.includes(m.id) && (!nextPureVeg || m.is_veg !== 0)
      );
      setUpsells(suggested);
    } catch (err) {
      console.error('Error fetching upsells:', err);
    }
  }, [removeNonVegItems, removeMissingItems, tableId, tableNumber, setTable, clearTable]);

  useEffect(() => {
    syncPureVegAndUpsells();
  }, [items.length, syncPureVegAndUpsells]);

  useEffect(() => {
    const SOCKET_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
    const socket = io(`${SOCKET_URL}/customer`);
    socket.on('settings:restaurantUpdated', (payload) => {
      if (payload?.menuTheme) setMenuThemeKey(payload.menuTheme);
      if (Array.isArray(payload?.customThemes)) setCustomThemes(payload.customThemes);
      if (payload?.presetOverrides) setPresetOverrides(payload.presetOverrides);
      if (payload?.storeClosed !== undefined) setStoreClosed(Boolean(payload.storeClosed));
      syncPureVegAndUpsells(payload?.pureVeg ?? null);
    });
    socket.on('settings:billingUpdated', (cfg) => {
      if (cfg?.menuTheme) setMenuThemeKey(cfg.menuTheme);
      if (Array.isArray(cfg?.customThemes)) setCustomThemes(cfg.customThemes);
      if (cfg?.presetOverrides) setPresetOverrides(cfg.presetOverrides);
      if (cfg?.storeClosed !== undefined) setStoreClosed(Boolean(cfg.storeClosed));
    });
    socket.on('settings:licenseUpdated', (payload) => {
      if (payload?.features?.qrMenu !== undefined) {
        setQrMenuEnabled(payload.features.qrMenu !== false);
      }
    });
    return () => {
      socket.disconnect();
    };
  }, [syncPureVegAndUpsells]);

  const placeOrder = async () => {
    if (!tableId || items.length === 0) return;
    setIsSubmitting(true);
    try {
      const res = await api.post('/orders', {
        tableId,
        source: 'customer',
        customerName: 'Guest',
        items: items.map(i => ({
          menuItemId: i.menuItemId,
          quantity: i.quantity,
          specialNotes: i.specialNotes,
          price: i.price,
          costPrice: i.cost_price
        }))
      });
      
      clearCart();
      setOrder(res.data.data.orderId, 'placed');
      navigate(`/order-status/${res.data.data.orderId}`);
    } catch (err) {
      const code = err.response?.data?.code;
      const msg = err.response?.data?.message || 'Error placing order';
      if (code === 'PURE_VEG_BLOCKED') {
        removeNonVegItems();
        setPureVeg(true);
        setRemovedNonVegNotice(true);
      } else if (code === 'MENU_ITEMS_STALE') {
        const missing = new Set((err.response?.data?.missingItemIds || []).map(Number));
        if (missing.size > 0) {
          const validIds = items.map(i => Number(i.menuItemId)).filter(id => !missing.has(id));
          removeMissingItems(validIds);
          setRemovedStaleNotice(true);
        } else {
          await syncPureVegAndUpsells();
        }
      } else if (code === 'TABLE_NOT_FOUND') {
        await syncPureVegAndUpsells();
      }
      alert(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const theme = getMenuTheme(menuThemeKey, customThemes, presetOverrides);
  const s = theme.styles || {};

  if (!qrMenuEnabled) {
    return (
      <div className="min-h-screen bg-[#0d0d0d] flex items-center justify-center p-6 text-center text-gray-200 font-sans">
        <div className="max-w-md w-full bg-[#121212] border border-white/10 rounded-3xl p-8 space-y-3 shadow-2xl">
          <h1 className="text-2xl font-serif font-black text-amber-400">QR Ordering Disabled</h1>
          <p className="text-sm text-gray-400 leading-relaxed">
            Customer self-ordering via QR menu is currently turned off. Please place your order through a restaurant staff member.
          </p>
        </div>
      </div>
    );
  }

  if (storeClosed) {
    return (
      <div className={`min-h-screen flex items-center justify-center p-6 text-center font-sans ${theme.pageBg}`} style={s.pageStyle}>
        <div className={`max-w-md w-full border rounded-3xl p-8 space-y-3 shadow-2xl ${theme.modalBg}`} style={s.modalStyle}>
          <h1 className={`text-2xl font-serif font-black ${theme.priceText}`} style={s.priceStyle}>Store Currently Closed</h1>
          <p className={`text-sm leading-relaxed ${theme.cardMuted}`} style={s.cardMutedStyle}>
            Ordering is temporarily paused while the store is closed. Please check back when we reopen.
          </p>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className={`min-h-screen flex flex-col items-center justify-center p-6 text-center font-sans ${theme.pageBg}`} style={s.pageStyle}>
        <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.5 }}>
          <ShoppingBag size={64} className={`mx-auto mb-6 opacity-35 ${theme.priceText}`} style={s.priceStyle} strokeWidth={1} />
          <h2 className="text-2xl font-serif font-black mb-4 tracking-wide">Your cart is empty</h2>
          <p className={`mb-8 ${theme.cardMuted}`} style={s.cardMutedStyle}>Looks like you haven&apos;t added anything to your cart yet.</p>
          <button onClick={() => navigate(-1)} className={`font-bold px-8 py-3 rounded-xl hover:scale-105 transition-transform cursor-pointer ${theme.primaryCta}`} style={s.primaryCtaStyle}>
            Back to Menu
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen pb-40 font-sans transition-colors duration-300 ${theme.pageBg}`} style={s.pageStyle}>
      <header className={`backdrop-blur-xl px-5 py-5 flex items-center border-b sticky top-0 z-50 ${theme.headerBg}`} style={s.headerStyle}>
        <button onClick={() => navigate(-1)} className="p-2 -ml-2 opacity-70 hover:opacity-100 transition-opacity cursor-pointer"><ArrowLeft size={24} /></button>
        <h1 className="text-2xl font-serif font-black ml-2 tracking-wide">Review Order</h1>
      </header>

      <div className="p-5 space-y-4 max-w-4xl mx-auto">
        {removedNonVegNotice && (
          <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-xs flex items-center justify-between gap-3">
            <span>Pure Veg mode is active — non-veg items were removed from your cart.</span>
            <button type="button" onClick={() => setRemovedNonVegNotice(false)} className="font-bold shrink-0">Dismiss</button>
          </div>
        )}
        {removedStaleNotice && (
          <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs flex items-center justify-between gap-3">
            <span>Menu was updated — unavailable item(s) from your previous cart were automatically removed.</span>
            <button type="button" onClick={() => setRemovedStaleNotice(false)} className="font-bold shrink-0">Dismiss</button>
          </div>
        )}
        <AnimatePresence>
          {items.map((item, idx) => (
            <motion.div 
              initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ delay: idx * 0.05 }}
              key={`${item.menuItemId}-${item.specialNotes || 'none'}`} 
              className={`p-4 rounded-2xl border backdrop-blur-sm relative overflow-hidden ${theme.cardBg}`}
              style={s.cardStyle}
            >
              <div className="flex justify-between items-start relative z-10">
                <div className="flex-1 pr-4">
                  <h3 className={`font-bold text-lg leading-tight mb-1 flex items-center gap-1.5 flex-wrap ${theme.cardText}`} style={s.cardTextStyle}>
                    <span>{item.name}</span>
                    {Boolean(item.is_spicy) && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-red-500/15 border border-red-500/35 text-red-400" title="Spicy Dish">
                        🌶️ Spicy
                      </span>
                    )}
                    {Boolean(item.is_chef_special) && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 border border-amber-500/35 text-amber-400" title="Chef's Special">
                        <ChefHat size={11} /> Chef&apos;s Special
                      </span>
                    )}
                  </h3>
                  {item.specialNotes && (
                    <p className={`text-xs font-medium mt-1 leading-snug ${theme.cardMuted}`} style={s.cardMutedStyle}>📝 {item.specialNotes}</p>
                  )}
                  <p className={`font-black mt-2 text-lg ${theme.priceText}`} style={s.priceStyle}>₹{item.price * item.quantity}</p>
                </div>
                <div className={`flex items-center gap-3 rounded-xl px-2 py-1.5 border ${theme.modalSurface}`} style={s.modalSurfaceStyle}>
                  <button onClick={() => {
                    if (item.quantity === 1) {
                      removeItem(item.menuItemId, item.specialNotes);
                    } else {
                      updateQuantity(item.menuItemId, -1, item.specialNotes);
                    }
                  }} className="p-1 opacity-70 hover:opacity-100 transition-opacity cursor-pointer">
                    {item.quantity === 1 ? <Trash2 size={16} className="text-red-500"/> : <Minus size={16}/>}
                  </button>
                  <span className="font-bold w-6 text-center">{item.quantity}</span>
                  <button onClick={() => updateQuantity(item.menuItemId, 1, item.specialNotes)} className="p-1 opacity-70 hover:opacity-100 transition-opacity cursor-pointer"><Plus size={16}/></button>
                </div>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>

        {upsells.length > 0 && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }} className="mt-10 mb-6">
            <h3 className={`font-serif font-black mb-4 tracking-wide text-lg ${theme.sectionTitle}`} style={s.sectionTitleStyle}>Add the perfect pair</h3>
            <div className="flex overflow-x-auto space-x-4 pb-4 scrollbar-hide">
              {upsells.map(u => {
                const sizes = getDishSizes(u);
                const displayPrice = getDisplayBasePrice(u);
                return (
                  <div
                    key={u.id}
                    onClick={() => setCustomizingUpsell(u)}
                    className={`min-w-[165px] max-w-[185px] border rounded-2xl p-4 shrink-0 cursor-pointer flex flex-col justify-between transition-all ${theme.cardBg}`}
                    style={s.cardStyle}
                  >
                    <div>
                      <div className="flex justify-between items-start mb-2 gap-1.5">
                        <h4 className={`text-sm font-bold line-clamp-2 leading-tight ${theme.cardText}`} style={s.cardTextStyle}>
                          {u.name}
                          {Boolean(u.is_spicy) && (
                            <span className="ml-1 inline-block align-middle text-xs" title="Spicy Dish" aria-label="Spicy Dish">🌶️</span>
                          )}
                          {Boolean(u.is_chef_special) && (
                            <ChefHat size={12} className="ml-1 inline-block align-middle text-amber-500" title="Chef's Special" aria-label="Chef's Special" />
                          )}
                        </h4>
                        {!pureVeg && (
                          <span className={`shrink-0 w-2 h-2 rounded-full ${u.is_veg ? 'bg-green-500' : 'bg-red-500'} mt-1`}></span>
                        )}
                      </div>
                      <p className={`text-sm font-black mb-3 ${theme.priceText}`} style={s.priceStyle}>
                        {sizes.length > 0 ? 'Select Size' : `₹${displayPrice}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCustomizingUpsell(u);
                      }}
                      className={`w-full text-xs font-black border rounded-lg py-2 transition-colors uppercase tracking-wider cursor-pointer ${theme.addBtn}`}
                      style={s.addBtnStyle}
                    >
                      Add +
                    </button>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </div>

      {/* Dish Customization Modal for Upsell Items */}
      <DishCustomizationModal
        item={customizingUpsell}
        pureVeg={pureVeg}
        theme={theme}
        onClose={() => setCustomizingUpsell(null)}
        onConfirm={(itemPayload) => {
          addItem(itemPayload);
          setCustomizingUpsell(null);
        }}
      />

      <motion.div
        initial={{ y: 100 }} animate={{ y: 0 }} transition={{ type: "spring", stiffness: 300, damping: 30 }}
        className={`fixed bottom-0 left-0 right-0 backdrop-blur-xl border-t p-5 pb-safe shadow-[0_-10px_40px_rgba(0,0,0,0.3)] z-50 ${theme.headerBg}`}
        style={s.headerStyle}
      >
        <div className="max-w-4xl mx-auto">
          <div className="flex justify-between items-center mb-4">
            <span className={`font-serif tracking-wider ${theme.cardMuted}`} style={s.cardMutedStyle}>Grand Total</span>
            <span className={`text-3xl font-black ${theme.priceText}`} style={s.priceStyle}>₹{getTotal()}</span>
          </div>
          <button 
            onClick={placeOrder}
            disabled={isSubmitting}
            className={`w-full font-black py-4.5 rounded-xl text-lg flex items-center justify-center gap-2 hover:scale-[1.01] transition-all active:scale-[0.98] disabled:opacity-50 disabled:hover:scale-100 disabled:cursor-not-allowed cursor-pointer ${theme.primaryCta}`}
            style={{ paddingTop: '1.125rem', paddingBottom: '1.125rem', ...(s.primaryCtaStyle || {}) }}
          >
            {isSubmitting ? 'Placing Order...' : 'Place Order'}
          </button>
        </div>
      </motion.div>
    </div>
  );
};

export default CartPage;
