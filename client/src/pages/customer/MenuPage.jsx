import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useSessionStore, useCartStore } from '../../store';
import api from '../../api';
import { ShoppingCart, Receipt, X, CheckCircle, CreditCard, FileText, BellRing, Flag, Leaf, UtensilsCrossed, Star, ExternalLink } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { io } from 'socket.io-client';
import { bindSocketBfcache } from '../../hooks/useSocket';
import {
  getDishSizes,
  getDishPreps,
  getDishAddons,
  getDishTagOptions,
  getDisplayBasePrice
} from '../../utils/menuCustomization';
import { getMenuTheme } from '../../utils/menuThemes';
import DishCustomizationModal from '../../components/customer/DishCustomizationModal';

const MenuPage = () => {
  const { tableId } = useParams();
  const navigate = useNavigate();
  const { tableNumber, setTable } = useSessionStore();
  const [pageResolvedTableId, setPageResolvedTableId] = useState(null);
  const { items: cartItems, addItem, removeNonVegItems } = useCartStore();

  const [menu, setMenu] = useState([]);
  const [categories, setCategories] = useState([]);
  const [activeCategory, setActiveCategory] = useState('All');
  const [isVegOnly, setIsVegOnly] = useState(false);
  const [pureVeg, setPureVeg] = useState(false);
  const [dietaryMode, setDietaryMode] = useState('all');
  const [menuShowPhotos, setMenuShowPhotos] = useState(true);
  const [menuThemeKey, setMenuThemeKey] = useState('midnight_gold');
  const [customThemes, setCustomThemes] = useState([]);
  const [presetOverrides, setPresetOverrides] = useState({});
  const [storeClosed, setStoreClosed] = useState(false);
  const [storeClosingTime, setStoreClosingTime] = useState('04:00');
  const [restaurantName, setRestaurantName] = useState('');
  const [googleReviewUrl, setGoogleReviewUrl] = useState('');
  const [qrMenuEnabled, setQrMenuEnabled] = useState(true);
  const [cartPurgedNotice, setCartPurgedNotice] = useState(false);
  const [search, setSearch] = useState('');

  const [trending, setTrending] = useState([]);
  const [recommendations, setRecommendations] = useState([]);

  const [customizingItem, setCustomizingItem] = useState(null);
  const [showBillPopup, setShowBillPopup] = useState(false);
  const [billRequested, setBillRequested] = useState(false);
  const [billAmount, setBillAmount] = useState(0);
  const [billSubtotal, setBillSubtotal] = useState(0);
  const [billTaxBreakdown, setBillTaxBreakdown] = useState([]);
  const [billOrders, setBillOrders] = useState([]);

  const handleAddClick = (item) => {
    setCustomizingItem(item);
  };

  const activeTableIdForApi = pageResolvedTableId || tableId;

  const refreshLiveOrderSummary = async (targetId = activeTableIdForApi) => {
    if (!targetId) return;
    try {
      const res = await api.get(`/billing/${targetId}`);
      const d = res.data?.data || {};
      setBillAmount(d.grandTotal || 0);
      setBillSubtotal(d.subtotal ?? d.grandTotal ?? 0);
      setBillTaxBreakdown(d.taxBreakdown || []);
      setBillOrders(d.orders || []);
    } catch {
      // Non-blocking fallback
    }
  };

  const handleBillRequest = async () => {
    await refreshLiveOrderSummary(activeTableIdForApi);
    setShowBillPopup(true);
    setBillRequested(false);
  };

  const submitBillRequest = async () => {
    try {
      const res = await api.post(`/billing/${activeTableIdForApi}/request`);
      if (res?.data?.data?.googleReviewUrl !== undefined) {
        setGoogleReviewUrl(res.data.data.googleReviewUrl || '');
      }
      if (res?.data?.data?.restaurantName) {
        setRestaurantName(res.data.data.restaurantName);
      }
      setBillRequested(true);
    } catch (err) {
      alert('Failed to request bill');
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

  const fetchMenuCatalog = useCallback(async (overridePureVeg = null) => {
    try {
      const [menuRes, catRes, cfgRes] = await Promise.all([
        api.get('/menu'),
        api.get('/menu/categories'),
        api.get('/settings/billing-config').catch(() => null)
      ]);
      const cfg = cfgRes?.data?.data || {};
      const nextPureVeg = overridePureVeg !== null
        ? Boolean(overridePureVeg)
        : Boolean(cfg.pureVeg ?? menuRes.data?.pureVeg);

      if (cfg.dietaryMode) setDietaryMode(cfg.dietaryMode);
      else if (overridePureVeg !== null) setDietaryMode(nextPureVeg ? 'pure_veg' : 'all');
      if (cfg.menuShowPhotos !== undefined) setMenuShowPhotos(Boolean(cfg.menuShowPhotos));
      if (cfg.menuTheme) setMenuThemeKey(cfg.menuTheme);
      if (Array.isArray(cfg.customThemes)) setCustomThemes(cfg.customThemes);
      if (cfg.presetOverrides && typeof cfg.presetOverrides === 'object') setPresetOverrides(cfg.presetOverrides);
      if (cfg.storeClosed !== undefined) setStoreClosed(Boolean(cfg.storeClosed));
      if (cfg.storeClosingTime) setStoreClosingTime(cfg.storeClosingTime);
      if (cfg.restaurantName) setRestaurantName(cfg.restaurantName);
      if (cfg.googleReviewUrl !== undefined) setGoogleReviewUrl(cfg.googleReviewUrl || '');

      const feats = cfgRes?.data?.data?.features || {};
      const qrEnabled = feats.qrMenu !== false;
      setQrMenuEnabled(qrEnabled);
      if (!qrEnabled) return;

      const aiEnabled = feats.analyticsAi !== false;

      setPureVeg(nextPureVeg);
      if (nextPureVeg) {
        setIsVegOnly(false);
        setCustomizingItem(prev => (prev && prev.is_veg === 0 ? null : prev));
        const currentCart = useCartStore.getState().items || [];
        if (currentCart.some(i => i.is_veg === 0 || i.is_veg === false)) {
          removeNonVegItems();
          setCartPurgedNotice(true);
        }
      }

      const rawMenu = menuRes.data?.data || [];
      setMenu(nextPureVeg ? rawMenu.filter(m => m.is_veg !== 0) : rawMenu);

      const nextCats = ['All', ...(catRes.data?.data || [])];
      setCategories(nextCats);
      setActiveCategory(prev => (nextCats.includes(prev) ? prev : 'All'));

      if (aiEnabled) {
        try {
          const trendRes = await api.get('/ai/trending');
          setTrending(trendRes.data?.trending || []);
        } catch {
          setTrending([]);
        }

        try {
          const cartItemIds = (useCartStore.getState().items || []).map(i => i.menuItemId);
          const recRes = await api.post('/ai/recommendations', { cartItemIds });
          setRecommendations(recRes.data?.recommendations || []);
        } catch {
          setRecommendations([]);
        }
      } else {
        setTrending([]);
        setRecommendations([]);
      }
    } catch (err) {
      console.error('Error loading menu catalog:', err);
    }
  }, [removeNonVegItems]);

  useEffect(() => {
    const init = async () => {
      setPageResolvedTableId(null);
      try {
        let fetchedTargetId = tableId;
        try {
          const allTablesRes = await api.get('/tables');
          const allTables = (allTablesRes.data?.data || []).filter(t => t.id !== 9991 && t.id !== 9992);
          const matched = tableId
            ? allTables.find(t => String(t.id) === String(tableId) || String(t.slug || '').toLowerCase() === String(tableId).toLowerCase())
            : null;

          if (matched) {
            const tableRes = await api.get(`/tables/${matched.id}`);
            const t = tableRes.data?.data || matched;
            const effectiveId = t.primary_table_id || t.id;
            fetchedTargetId = effectiveId;
            const displayLabel = t.primary_table_number
              ? `${t.table_number} (Merged → ${t.primary_table_number})`
              : t.table_number;
            setPageResolvedTableId(effectiveId);
            setTable(effectiveId, displayLabel);
          } else if (allTables.length > 0) {
            const firstT = allTables[0];
            const effectiveId = firstT.merged_with_id || firstT.id;
            const primaryT = firstT.merged_with_id ? allTables.find(x => x.id === firstT.merged_with_id) : null;
            fetchedTargetId = effectiveId;
            setPageResolvedTableId(effectiveId);
            setTable(effectiveId, primaryT ? `${firstT.table_number} (Merged → ${primaryT.table_number})` : firstT.table_number);
          } else if (tableId) {
            setPageResolvedTableId(tableId);
            setTable(tableId, `Table ${tableId}`);
          } else {
            setPageResolvedTableId(1);
            setTable(1, 'Menu Preview');
          }
        } catch {
          const fallbackId = tableId || 1;
          setPageResolvedTableId(fallbackId);
          setTable(fallbackId, tableId ? `Table ${tableId}` : 'Menu Preview');
        }

        refreshLiveOrderSummary(fetchedTargetId);
        await fetchMenuCatalog();
      } catch (err) {
        console.error('Error initializing menu:', err);
      }
    };
    init();
  }, [tableId, fetchMenuCatalog]);

  const socketRef = useRef(null);

  useEffect(() => {
    const roomTableId = activeTableIdForApi;
    if (!roomTableId) return;

    const SOCKET_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
    const socket = io(`${SOCKET_URL}/customer`);
    socketRef.current = socket;
    const joinTableRoom = () => socket.emit('join:table', { tableId: roomTableId });
    joinTableRoom();
    socket.on('connect', joinTableRoom);

    socket.on('kot:statusUpdate', ({ orderId, newStatus }) => {
      setBillOrders(prev => prev.map(order =>
        order.id === orderId
          ? { ...order, kot_status: newStatus }
          : order
      ));
    });

    socket.on('table:orderUpdated', () => {
      refreshLiveOrderSummary(roomTableId);
    });

    socket.on('settings:billingUpdated', (cfg) => {
      refreshLiveOrderSummary(roomTableId);
      if (cfg?.dietaryMode) setDietaryMode(cfg.dietaryMode);
      if (cfg?.menuShowPhotos !== undefined) setMenuShowPhotos(Boolean(cfg.menuShowPhotos));
      if (cfg?.menuTheme) setMenuThemeKey(cfg.menuTheme);
      if (Array.isArray(cfg?.customThemes)) setCustomThemes(cfg.customThemes);
      if (cfg?.presetOverrides) setPresetOverrides(cfg.presetOverrides);
      if (cfg?.storeClosed !== undefined) setStoreClosed(Boolean(cfg.storeClosed));
      if (cfg?.storeClosingTime) setStoreClosingTime(cfg.storeClosingTime);
      if (cfg?.restaurantName) setRestaurantName(cfg.restaurantName);
      if (cfg?.googleReviewUrl !== undefined) setGoogleReviewUrl(cfg.googleReviewUrl || '');
      if (cfg && cfg.pureVeg !== undefined) {
        fetchMenuCatalog(cfg.pureVeg);
      }
    });

    socket.on('settings:restaurantUpdated', (payload) => {
      if (payload?.dietaryMode) setDietaryMode(payload.dietaryMode);
      if (payload?.menuShowPhotos !== undefined) setMenuShowPhotos(Boolean(payload.menuShowPhotos));
      if (payload?.menuTheme) setMenuThemeKey(payload.menuTheme);
      if (Array.isArray(payload?.customThemes)) setCustomThemes(payload.customThemes);
      if (payload?.presetOverrides) setPresetOverrides(payload.presetOverrides);
      if (payload?.storeClosed !== undefined) setStoreClosed(Boolean(payload.storeClosed));
      if (payload?.storeClosingTime) setStoreClosingTime(payload.storeClosingTime);
      fetchMenuCatalog(payload?.pureVeg ?? null);
    });

    socket.on('settings:licenseUpdated', (payload) => {
      if (payload?.features?.qrMenu !== undefined) {
        setQrMenuEnabled(payload.features.qrMenu !== false);
      }
      fetchMenuCatalog();
    });

    socket.on('menu:updated', () => {
      fetchMenuCatalog();
    });

    socket.on('order:billed', () => {
      setBillOrders([]);
      setBillAmount(0);
      setBillSubtotal(0);
      setBillTaxBreakdown([]);
    });

    const unbindBfcache = bindSocketBfcache(socket, () => {
      joinTableRoom();
      refreshLiveOrderSummary(roomTableId);
    });
    const interval = setInterval(() => refreshLiveOrderSummary(roomTableId), 15000);

    return () => {
      unbindBfcache();
      clearInterval(interval);
      socket.disconnect();
    };
  }, [activeTableIdForApi]);

  const callStaff = () => {
    if (!activeTableIdForApi) return;
    const confirmCall = window.confirm("Do you want to call a staff member for assistance?");
    if (confirmCall) {
      if (socketRef.current) {
        socketRef.current.emit('help:request', { tableId: activeTableIdForApi });
        alert("A staff member has been notified and will assist you shortly.");
      }
    }
  };

  const [showReportModal, setShowReportModal] = useState(false);
  const [reportStep, setReportStep] = useState('type'); // 'type' | 'food' | 'other'
  const [orderedItems, setOrderedItems] = useState([]);
  const [selectedItems, setSelectedItems] = useState([]);
  const [selectedChip, setSelectedChip] = useState('');
  const [reportDescription, setReportDescription] = useState('');
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);

  const fetchOrderedItems = async (targetTable = activeTableIdForApi) => {
    if (!targetTable) return;
    try {
      const res = await api.get(`/billing/${targetTable}`);
      const orders = ((res.data.data && res.data.data.orders) || []).filter(o => o.status !== 'cancelled');
      const itemsMap = {};
      orders.forEach(o => {
        const items = o.items || [];
        items.forEach(item => {
          if (item.menu_item_id && item.name) {
            itemsMap[item.menu_item_id] = item.name;
          }
        });
      });
      setOrderedItems(Object.entries(itemsMap).map(([id, name]) => ({ id: parseInt(id), name })));
    } catch (err) {
      console.error('Error fetching ordered items:', err);
    }
  };

  useEffect(() => {
    if (showReportModal && activeTableIdForApi) {
      fetchOrderedItems(activeTableIdForApi);
    }
  }, [showReportModal, activeTableIdForApi]);

  const handleReportSubmit = async () => {
    const isOtherType = reportStep === 'other';
    const trimmedDesc = reportDescription.trim();
    const targetTable = activeTableIdForApi;

    if (!targetTable) {
      alert("Unable to detect your table. Please re-scan the table QR code.");
      return;
    }

    if (isOtherType) {
      if (!selectedChip) {
        alert("Please select a concern type.");
        return;
      }
      if (selectedChip === 'Other' && trimmedDesc.length < 10) {
        alert("Please describe the problem with at least 10 characters.");
        return;
      }
    } else {
      if (selectedItems.length === 0) {
        alert("Please select at least one food item.");
        return;
      }
      if ((!selectedChip || selectedChip === 'Other') && trimmedDesc.length < 10) {
        alert("Please select an issue reason or describe the problem (at least 10 characters).");
        return;
      }
    }

    const descriptionPayload = isOtherType
      ? (selectedChip === 'Other' ? trimmedDesc : (trimmedDesc ? `${selectedChip}: ${trimmedDesc}` : selectedChip))
      : (selectedChip && selectedChip !== 'Other'
          ? (trimmedDesc ? `${selectedChip}: ${trimmedDesc}` : `${selectedChip} — ${selectedItems.join(', ')}`)
          : trimmedDesc);

    setIsSubmittingReport(true);
    try {
      const payload = {
        tableId: targetTable,
        type: reportStep,
        description: descriptionPayload,
        items: reportStep === 'food' 
          ? selectedItems.map(name => ({ name, issue: selectedChip || 'Other' }))
          : []
      };

      await api.post('/reports', payload);
      alert(
        reportStep === 'food'
          ? "Your report has been sent to the restaurant staff. We will resolve it as soon as possible."
          : "Thank you. Your issue has been reported to the restaurant staff."
      );
      setShowReportModal(false);
      setReportStep('type');
      setSelectedItems([]);
      setSelectedChip('');
      setReportDescription('');
    } catch (err) {
      alert(err.response?.data?.error || "Failed to submit report. Please try again.");
    } finally {
      setIsSubmittingReport(false);
    }
  };

  const cartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const cartTotal = cartItems.reduce((sum, item) => sum + (item.price * item.quantity), 0);

  const filteredMenu = menu.filter(item => {
    if (pureVeg && item.is_veg === 0) return false;
    if (activeCategory !== 'All' && item.category !== activeCategory) return false;
    if (!pureVeg && isVegOnly && item.is_veg === 0) return false;
    if (search && !item.name.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  }).sort((a, b) => {
    // Sort logic: available items first, out-of-stock items last
    if (a.is_available === b.is_available) return 0;
    return a.is_available ? -1 : 1;
  });

  const theme = getMenuTheme(menuThemeKey, customThemes, presetOverrides);
  const s = theme.styles || {};

  if (!qrMenuEnabled) {
    return (
      <div className="min-h-screen bg-[#0d0d0d] flex items-center justify-center p-6 text-center text-gray-200 font-sans">
        <div className="max-w-md w-full bg-[#121212] border border-white/10 rounded-3xl p-8 space-y-3 shadow-2xl">
          <h1 className="text-2xl font-serif font-black text-amber-400">QR Code Menu Unavailable</h1>
          <p className="text-sm text-gray-400 leading-relaxed">
            Self-service QR code ordering is currently disabled for this restaurant. Please place your order with our dining staff.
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
            We are closed for orders right now (Daily closing time: {storeClosingTime}). Please check back during operating hours or ask our staff for assistance.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen pb-32 font-sans transition-colors duration-300 ${theme.pageBg}`} style={s.pageStyle}>
      {/* Header (Glassmorphism) */}
      <header
        className={`sticky top-0 backdrop-blur-xl border-b shadow-md z-50 px-4 sm:px-5 py-3.5 sm:py-4 flex justify-between items-center transition-all duration-300 ${theme.headerBg}`}
        style={s.headerStyle}
      >
        <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.5 }}>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className={`text-2xl sm:text-3xl font-serif font-black tracking-tight ${theme.brandTitle}`} style={s.brandStyle}>Yummy Bites</h1>
            {pureVeg && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-500 text-[11px] font-bold">
                <Leaf size={11} />
                {dietaryMode === 'veg_jain' ? 'Veg & Jain' : 'Pure Veg'}
              </span>
            )}
          </div>
          <p className={`text-xs font-medium uppercase tracking-widest mt-1 flex items-center gap-2 ${theme.subAccentText}`} style={s.subAccentStyle}>
            <span className={`w-1.5 h-1.5 rounded-full animate-pulse ${theme.dotAccent}`} style={s.dotStyle}></span>
            Table {tableNumber || '...'}
          </p>
        </motion.div>
        <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.5 }} className="flex items-center gap-2">
          <button
            onClick={handleBillRequest}
            className={`relative flex items-center gap-2 rounded-full border transition-all cursor-pointer ${
              billOrders.length > 0
                ? `px-3.5 py-2 ${theme.billBtnActive}`
                : `p-2.5 ${theme.billBtnIdle}`
            }`}
            style={billOrders.length > 0 ? s.billBtnActiveStyle : s.billBtnIdleStyle}
            title="View Table's Current Order & Running Total"
          >
            <Receipt size={18} strokeWidth={1.75} />
            {billOrders.length > 0 && (
              <span className="text-xs font-black tracking-wide">
                Running Bill · ₹{billAmount}
              </span>
            )}
          </button>
          <button
            onClick={() => setShowReportModal(true)}
            className="relative p-2.5 bg-red-500/10 rounded-full border border-red-500/20 hover:bg-red-500/20 transition-all text-red-500"
            title="Report an Issue"
          >
            <Flag size={20} strokeWidth={1.5} />
          </button>
        </motion.div>
      </header>

      {/* Cart Purge Notice when Restaurant Enables Pure Veg */}
      {cartPurgedNotice && (
        <div className="mx-5 mt-4 p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-xs flex items-center justify-between gap-3">
          <span>Pure Veg mode is active — non-veg items were removed from your cart.</span>
          <button type="button" onClick={() => setCartPurgedNotice(false)} className="font-bold shrink-0">Dismiss</button>
        </div>
      )}

      {/* Search & Filters */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="px-4 sm:px-5 py-5 space-y-4 relative z-10 max-w-7xl mx-auto">
        <div className="relative group">
          <input
            type="text"
            placeholder="Search your cravings..."
            className={`w-full pl-11 pr-4 py-3 border rounded-2xl transition-all outline-none font-medium text-sm sm:text-base ${theme.inputBg}`}
            style={s.inputStyle}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <svg className="absolute left-3.5 top-3.5 w-5 h-5 opacity-50 transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path></svg>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex space-x-2 overflow-x-auto pb-2 scrollbar-hide pt-1 w-full">
            {categories.map((cat, idx) => (
              <motion.button
                initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 + (idx * 0.03) }}
                whileTap={{ scale: 0.95 }}
                key={cat}
                onClick={() => setActiveCategory(cat)}
                className={`whitespace-nowrap px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all duration-200 border cursor-pointer
                  ${activeCategory === cat ? theme.pillActive : theme.pillIdle}`}
                style={activeCategory === cat ? s.pillActiveStyle : s.pillIdleStyle}
              >
                {cat}
              </motion.button>
            ))}
          </div>
          {!pureVeg && (
            <motion.label initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2 }} className={`flex items-center space-x-2 shrink-0 px-2.5 py-2 rounded-xl border cursor-pointer transition-colors ${theme.toggleWrap}`} style={s.toggleStyle}>
              <input
                type="checkbox"
                checked={isVegOnly}
                onChange={() => setIsVegOnly(!isVegOnly)}
                className="accent-green-500 w-4 h-4 cursor-pointer"
              />
              <span className="text-xs sm:text-sm font-semibold text-green-600 tracking-wide">VEG</span>
            </motion.label>
          )}
        </div>
      </motion.div>

      {/* AI Recommendations */}
      {recommendations.length > 0 && !search && activeCategory === 'All' && (
        <div className="px-4 sm:px-5 pt-1 pb-6 max-w-7xl mx-auto">
          <h2 className={`text-lg font-black mb-3 flex items-center gap-2 ${theme.sectionTitle}`} style={s.sectionTitleStyle}>
            <span className="text-xl">✨</span> Top Picks For You
          </h2>
          <div className="flex overflow-x-auto space-x-3 pb-3 scrollbar-hide">
            {menu.filter(m => recommendations.includes(m.id) && (!pureVeg || m.is_veg !== 0) && (!isVegOnly || m.is_veg !== 0)).map(item => {
              const baseDisplay = getDisplayBasePrice(item);
              const hasSizes = getDishSizes(item).length > 0;
              return (
                <motion.div
                  whileHover={{ y: -3 }}
                  whileTap={{ scale: 0.98 }}
                  key={item.id}
                  onClick={() => handleAddClick(item)}
                  className={`min-w-[165px] max-w-[185px] rounded-2xl p-3.5 border flex flex-col justify-between shrink-0 cursor-pointer ${theme.recCardBg}`}
                  style={s.recCardStyle}
                >
                  <div>
                    <div className="flex justify-between items-start mb-1.5 gap-1.5">
                      <h3 className={`font-bold text-sm line-clamp-2 leading-tight ${theme.recTitle}`} style={s.cardTextStyle}>
                        {item.name}
                        {Boolean(item.is_spicy) && (
                          <span className="ml-1 inline-block align-middle text-xs" title="Spicy Dish" aria-label="Spicy Dish">🌶️</span>
                        )}
                      </h3>
                      {!pureVeg && (
                        <span className={`shrink-0 w-2.5 h-2.5 rounded-full ${item.is_veg ? 'bg-green-500' : 'bg-red-500'} mt-1`}></span>
                      )}
                    </div>
                    <p className={`font-black text-sm ${theme.recPrice}`} style={s.priceStyle}>{hasSizes ? `From ₹${baseDisplay}` : `₹${baseDisplay}`}</p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleAddClick(item); }}
                    className={`w-full mt-3 py-2 rounded-xl text-xs font-bold shadow-sm transition-all cursor-pointer ${theme.recBtn}`}
                    style={s.recBtnStyle}
                  >
                    Add +
                  </button>
                </motion.div>
              );
            })}
          </div>
        </div>
      )}

      {/* Menu 2x2 Responsive Grid */}
      <div className="px-4 sm:px-5 space-y-10 max-w-7xl mx-auto">
        {categories.filter(c => c !== 'All').map((category, catIdx) => {
          const items = filteredMenu.filter(m => m.category === category);
          if (items.length === 0) return null;

          return (
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 + (catIdx * 0.05) }} key={category} className="scroll-mt-28" id={`cat-${category}`}>
              <h2 className={`text-xl sm:text-2xl font-serif font-black mb-4 sm:mb-5 tracking-wide flex items-center gap-3 ${theme.sectionTitle}`} style={s.sectionTitleStyle}>
                <span>{category}</span>
                <div className={`h-[1px] bg-gradient-to-r ${theme.sectionLine} to-transparent flex-1 mt-0.5`}></div>
              </h2>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
                {items.map((item) => {
                  const sizes = getDishSizes(item);
                  const preps = getDishPreps(item);
                  const addons = getDishAddons(item);
                  const { hasPrepOptions, prepChoices } = getDishTagOptions(item, pureVeg);
                  const displayPrice = getDisplayBasePrice(item);
                  const cartEntriesForItem = cartItems.filter(c => c.menuItemId === item.id);
                  const totalInCartQty = cartEntriesForItem.reduce((sum, c) => sum + (c.quantity || 1), 0);

                  return (
                    <motion.div
                      whileTap={{ scale: 0.98 }}
                      key={item.id}
                      onClick={() => item.is_available && handleAddClick(item)}
                      className={`rounded-2xl border p-2.5 sm:p-3.5 flex flex-col justify-between transition-all duration-200 cursor-pointer relative ${theme.cardBg} ${
                        totalInCartQty > 0 ? 'ring-2 ring-rose-500/75 shadow-lg' : ''
                      } ${!item.is_available ? 'opacity-50 grayscale cursor-not-allowed' : ''}`}
                      style={s.cardStyle}
                    >
                      {menuShowPhotos ? (
                        <>
                          <div>
                            <div className="relative w-full aspect-[4/3] rounded-xl overflow-hidden mb-2.5 border border-black/10 group">
                              {item.image_url ? (
                                <img
                                  src={item.image_url}
                                  alt={item.name}
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                  loading="lazy"
                                />
                              ) : (
                                <div className={`w-full h-full flex flex-col items-center justify-center ${theme.isDark ? 'bg-white/[0.04] text-gray-500' : 'bg-black/[0.04] text-stone-400'}`}>
                                  <UtensilsCrossed size={22} className="opacity-50 mb-1" />
                                  <span className="text-[10px] font-bold uppercase tracking-wider opacity-70">{item.category}</span>
                                </div>
                              )}
                              {!pureVeg && (
                                <span className={`absolute top-2 left-2 w-4 h-4 border rounded-sm flex items-center justify-center shadow ${item.is_veg ? 'border-green-600 bg-white/90' : 'border-red-600 bg-white/90'}`}>
                                  <span className={`w-2 h-2 rounded-full ${item.is_veg ? 'bg-green-600' : 'bg-red-600'}`}></span>
                                </span>
                              )}
                              {Boolean(item.is_spicy) && (
                                <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-black bg-red-600/90 text-white shadow flex items-center gap-0.5" title="Spicy Dish">
                                  🌶️ Spicy
                                </span>
                              )}
                              {totalInCartQty > 0 && (
                                <span className="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-600 text-white shadow flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-white" />
                                  {totalInCartQty} in cart
                                </span>
                              )}
                              {sizes.length > 0 && (
                                <span className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded-full text-[10px] font-black bg-black/75 text-amber-300 backdrop-blur-sm">
                                  {sizes.length} Sizes
                                </span>
                              )}
                            </div>

                            <h3 className={`font-bold text-sm sm:text-base leading-snug line-clamp-2 ${theme.cardText}`} style={s.cardTextStyle}>
                              {item.name}
                              {Boolean(item.is_spicy) && (
                                <span className="ml-1.5 inline-block align-middle text-xs sm:text-sm" title="Spicy Dish" aria-label="Spicy Dish">🌶️</span>
                              )}
                            </h3>
                            {item.description && (
                              <p className={`text-[11px] sm:text-xs line-clamp-2 mt-1 leading-relaxed ${theme.cardMuted}`} style={s.cardMutedStyle}>{item.description}</p>
                            )}
                            {cartEntriesForItem.length > 0 && (
                              <div className="mt-2 space-y-0.5 rounded-lg px-2 py-1 bg-rose-500/10 border border-rose-500/25">
                                {cartEntriesForItem.slice(0, 2).map((ce, cIdx) => (
                                  <p key={cIdx} className="text-[10px] font-bold text-rose-500 truncate">
                                    {ce.quantity}× {ce.specialNotes || (hasPrepOptions ? 'Regular' : 'Added')}
                                  </p>
                                ))}
                                {cartEntriesForItem.length > 2 && (
                                  <p className="text-[9px] font-bold text-rose-400">+{cartEntriesForItem.length - 2} more variant(s)</p>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="pt-2.5 mt-2 flex items-center justify-between gap-2 border-t border-current/10">
                            <div>
                              <p className={`font-black text-sm sm:text-base tracking-tight ${theme.priceText}`} style={s.priceStyle}>
                                {sizes.length > 0 ? `From ₹${displayPrice}` : `₹${displayPrice}`}
                              </p>
                              {(sizes.length > 0 || preps.length > 0 || addons.length > 0 || hasPrepOptions) && (
                                <p className={`text-[10px] ${theme.cardMuted}`} style={s.cardMutedStyle}>Customizable</p>
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={!item.is_available}
                              onClick={(e) => { e.stopPropagation(); handleAddClick(item); }}
                              className={`font-black px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl border text-[11px] sm:text-xs uppercase tracking-wider transition-all shrink-0 cursor-pointer ${
                                !item.is_available ? theme.soldOutBtn : theme.addBtn
                              }`}
                              style={item.is_available ? (totalInCartQty > 0 ? s.primaryCtaStyle : s.addBtnStyle) : undefined}
                            >
                              {!item.is_available ? 'Sold Out' : (totalInCartQty > 0 ? `Add + (${totalInCartQty})` : 'Add +')}
                            </button>
                          </div>
                        </>
                      ) : (
                        /* Photo-Free Editorial Card Layout (zero Veg badge when Pure Veg / Veg & Jain active) */
                        <>
                          <div>
                            {(!pureVeg || Boolean(item.is_spicy) || sizes.length > 0 || preps.length > 0 || addons.length > 0 || totalInCartQty > 0) && (
                              <div className="flex items-center justify-between gap-1.5 mb-2">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {!pureVeg && (
                                    <span className={`w-3.5 h-3.5 border rounded-sm flex items-center justify-center shrink-0 ${item.is_veg ? 'border-green-600' : 'border-red-600'}`}>
                                      <span className={`w-1.5 h-1.5 rounded-full ${item.is_veg ? 'bg-green-600' : 'bg-red-600'}`}></span>
                                    </span>
                                  )}
                                  {Boolean(item.is_spicy) && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-red-500/15 border border-red-500/35 text-red-500" title="Spicy Dish">
                                      🌶️ Spicy
                                    </span>
                                  )}
                                  {totalInCartQty > 0 && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-600 text-white">
                                      <span className="w-1.5 h-1.5 rounded-full bg-white" />
                                      {totalInCartQty} Added
                                    </span>
                                  )}
                                </div>
                                {sizes.length > 0 ? (
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${theme.tagPill}`} style={s.tagPillStyle}>
                                    {sizes.length} Sizes
                                  </span>
                                ) : preps.length > 0 ? (
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${theme.tagPill}`} style={s.tagPillStyle}>
                                    {preps.length} Prep
                                  </span>
                                ) : addons.length > 0 ? (
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${theme.tagPill}`} style={s.tagPillStyle}>
                                    +Add-ons
                                  </span>
                                ) : null}
                              </div>
                            )}

                            <h3 className={`font-serif font-bold text-sm sm:text-base leading-snug line-clamp-2 ${theme.cardText}`} style={s.cardTextStyle}>{item.name}</h3>
                            {item.description && (
                              <p className={`text-[11px] sm:text-xs line-clamp-2 mt-1 leading-relaxed ${theme.cardMuted}`} style={s.cardMutedStyle}>{item.description}</p>
                            )}
                            {cartEntriesForItem.length > 0 && (
                              <div className="mt-2 space-y-0.5 rounded-lg px-2 py-1 bg-rose-500/10 border border-rose-500/25">
                                {cartEntriesForItem.slice(0, 2).map((ce, cIdx) => (
                                  <p key={cIdx} className="text-[10px] font-bold text-rose-500 truncate">
                                    {ce.quantity}× {ce.specialNotes || (hasPrepOptions ? 'Regular' : 'Added')}
                                  </p>
                                ))}
                                {cartEntriesForItem.length > 2 && (
                                  <p className="text-[9px] font-bold text-rose-400">+{cartEntriesForItem.length - 2} more variant(s)</p>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="pt-3 mt-3 border-t border-current/10 flex items-center justify-between gap-2">
                            <div>
                              <p className={`font-black text-sm sm:text-base tracking-tight ${theme.priceText}`} style={s.priceStyle}>
                                {sizes.length > 0 ? `From ₹${displayPrice}` : `₹${displayPrice}`}
                              </p>
                              {preps.length > 0 ? (
                                <p className={`text-[10px] truncate max-w-[130px] ${theme.cardMuted}`} style={s.cardMutedStyle}>
                                  {preps.map(p => p.name).join(' / ')}
                                </p>
                              ) : hasPrepOptions ? (
                                <p className={`text-[10px] ${theme.cardMuted}`} style={s.cardMutedStyle}>
                                  {prepChoices.join(' / ')}
                                </p>
                              ) : (sizes.length > 0 || addons.length > 0) ? (
                                <p className={`text-[10px] ${theme.cardMuted}`} style={s.cardMutedStyle}>Customizable</p>
                              ) : null}
                            </div>
                            <button
                              type="button"
                              disabled={!item.is_available}
                              onClick={(e) => { e.stopPropagation(); handleAddClick(item); }}
                              className={`font-black px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl border text-[11px] sm:text-xs uppercase tracking-wider transition-all shrink-0 cursor-pointer ${
                                !item.is_available ? theme.soldOutBtn : theme.addBtn
                              }`}
                              style={item.is_available ? (totalInCartQty > 0 ? s.primaryCtaStyle : s.addBtnStyle) : undefined}
                            >
                              {!item.is_available ? 'Sold Out' : (totalInCartQty > 0 ? `Add + (${totalInCartQty})` : 'Add +')}
                            </button>
                          </div>
                        </>
                      )}
                    </motion.div>
                  );
                })}
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Dish Customization Modal */}
      <DishCustomizationModal
        item={customizingItem}
        pureVeg={pureVeg}
        theme={theme}
        onClose={() => setCustomizingItem(null)}
        onConfirm={(itemPayload) => {
          addItem(itemPayload);
          setCustomizingItem(null);
        }}
      />

      {/* Bill Popup */}
      <AnimatePresence>
        {showBillPopup && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/70 z-[110] flex items-end sm:items-center justify-center backdrop-blur-sm"
            onClick={() => !billRequested && setShowBillPopup(false)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 25 }}
              className={`w-full sm:max-w-md sm:rounded-3xl rounded-t-3xl border shadow-[0_-10px_40px_rgba(0,0,0,0.6)] max-h-[85vh] overflow-y-auto scrollbar-hide ${theme.modalBg}`}
              style={s.modalStyle}
              onClick={e => e.stopPropagation()}
            >
              {billRequested ? (
                <div className="p-7 sm:p-9 text-center space-y-5">
                  <div>
                    <CheckCircle size={56} className={`mx-auto mb-4 ${theme.priceText}`} style={s.priceStyle} />
                    <h3 className={`text-2xl font-serif font-black tracking-wide ${theme.priceText}`} style={s.priceStyle}>Bill Requested!</h3>
                    <p className={`mt-2 text-sm ${theme.cardMuted}`} style={s.cardMutedStyle}>Your bill request has been sent. A waiter will bring the bill shortly.</p>
                  </div>

                  <div className={`rounded-2xl border p-5 space-y-3 text-center ${theme.modalSurface}`} style={s.modalSurfaceStyle}>
                    <div className="flex items-center justify-center gap-1 text-amber-400">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Star key={n} size={18} className="fill-amber-400 text-amber-400" />
                      ))}
                    </div>
                    <div>
                      <h4 className="font-serif font-black text-base">Hope you loved our food!</h4>
                      <p className={`text-xs mt-1 leading-relaxed ${theme.cardMuted}`} style={s.cardMutedStyle}>
                        Had a great experience{restaurantName ? ` at ${restaurantName}` : ''}? Leave a quick rating for us in your browser — it really helps!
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
                    onClick={() => {
                      setShowBillPopup(false);
                      setBillRequested(false);
                    }}
                    className={`w-full py-3 rounded-xl border font-bold text-xs uppercase tracking-wider cursor-pointer ${theme.secondaryCta}`}
                    style={s.secondaryCtaStyle}
                  >
                    Back to Menu
                  </button>
                </div>
              ) : (
                <>
                  <div className={`sticky top-0 backdrop-blur-xl border-b border-current/10 px-6 py-5 flex justify-between items-center z-10 ${theme.modalBg}`} style={s.modalStyle}>
                    <div>
                      <h2 className="text-xl font-serif font-black tracking-wide">Your Table&apos;s Current Order</h2>
                      <p className={`text-xs mt-1 uppercase tracking-widest font-bold ${theme.priceText}`} style={s.priceStyle}>{tableNumber} · Live Running Total</p>
                    </div>
                    <button onClick={() => setShowBillPopup(false)} className={`rounded-full p-2 transition-colors border cursor-pointer ${theme.secondaryCta}`} style={s.secondaryCtaStyle}>
                      <X size={20} />
                    </button>
                  </div>

                  {billOrders.length === 0 ? (
                    <div className="p-10 text-center">
                      <p className={`text-lg font-serif italic ${theme.cardMuted}`} style={s.cardMutedStyle}>No orders placed yet</p>
                    </div>
                  ) : (
                    <>
                      <div className="px-6 py-5 space-y-5">
                        {billOrders.map(order => (
                          <div key={order.id} className={`border rounded-2xl overflow-hidden ${theme.modalSurface}`} style={s.modalSurfaceStyle}>
                            <div className="px-5 py-3 flex justify-between items-center text-xs font-bold opacity-80 uppercase tracking-widest border-b border-current/10">
                              <span>Order #{order.id}</span>
                              {(() => {
                                const status = order.kot_status || order.status;
                                if (!status) return null;
                                const statusMap = {
                                  placed: { text: 'Placed', color: 'bg-blue-500/15 text-blue-500 border-blue-500/30' },
                                  received: { text: 'In Kitchen', color: 'bg-purple-500/15 text-purple-500 border-purple-500/30' },
                                  preparing: { text: 'Preparing', color: 'bg-amber-500/15 text-amber-500 border-amber-500/30' },
                                  ready: { text: 'Ready', color: 'bg-orange-500/15 text-orange-500 border-orange-500/30' },
                                  served: { text: 'Served', color: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30' }
                                };
                                const badge = statusMap[status] || { text: status.toUpperCase(), color: 'bg-current/10 border-current/20' };
                                return (
                                  <span className={`px-2 py-0.5 rounded text-[10px] tracking-wider font-black border ${badge.color}`}>
                                    {badge.text}
                                  </span>
                                );
                              })()}
                            </div>
                            <div className="divide-y divide-current/10">
                              {order.items.map(item => (
                                <div key={item.id} className="px-5 py-3.5 flex justify-between items-start">
                                  <div className="flex-1">
                                    <p className="text-sm font-semibold">
                                      <span className={`mr-1 font-black ${theme.priceText}`} style={s.priceStyle}>{item.quantity}x</span> {item.name}
                                    </p>
                                    {item.special_notes && (
                                      <p className={`text-xs font-medium mt-1 ${theme.cardMuted}`} style={s.cardMutedStyle}>
                                        📝 {item.special_notes}
                                      </p>
                                    )}
                                  </div>
                                  <span className="text-sm font-black ml-4">₹{item.price * item.quantity}</span>
                                </div>
                              ))}
                            </div>
                            <div className="px-5 py-3 flex justify-between text-sm font-bold border-t border-current/10">
                              <span className={theme.cardMuted} style={s.cardMutedStyle}>Subtotal</span>
                              <span className={theme.priceText} style={s.priceStyle}>₹{order.total_amount}</span>
                            </div>
                          </div>
                        ))}

                        <div className="border-t-2 border-current/15 rounded-xl px-2 mt-6 pt-4 space-y-1.5">
                          <div className={`flex justify-between text-xs ${theme.cardMuted}`} style={s.cardMutedStyle}>
                            <span>Items Subtotal</span>
                            <span>₹{Number(billSubtotal).toFixed(2)}</span>
                          </div>
                          {billTaxBreakdown.map((t, idx) => (
                            <div key={idx} className={`flex justify-between text-xs ${theme.cardMuted}`} style={s.cardMutedStyle}>
                              <span>{t.name}{t.type === 'percent' ? ` (${t.rate}%)` : ''}</span>
                              <span>+₹{Number(t.amount).toFixed(2)}</span>
                            </div>
                          ))}
                          <div className="flex justify-between items-center pt-2">
                            <span className="text-lg font-serif tracking-wider">Grand Total</span>
                            <span className={`text-3xl font-black ${theme.priceText}`} style={s.priceStyle}>₹{Number(billAmount).toFixed(2)}</span>
                          </div>
                        </div>
                      </div>

                      <div className={`sticky bottom-0 backdrop-blur-xl border-t border-current/10 px-6 py-5 space-y-3 pb-safe z-10 ${theme.modalBg}`} style={s.modalStyle}>
                        <button
                          onClick={() => {
                            alert('Online payment coming soon!');
                          }}
                          className={`w-full border font-bold py-3.5 rounded-xl flex items-center justify-center gap-2 transition-colors uppercase tracking-wider text-sm cursor-pointer ${theme.secondaryCta}`}
                          style={s.secondaryCtaStyle}
                        >
                          <CreditCard size={18} />
                          Pay Online
                        </button>
                        <button
                          onClick={submitBillRequest}
                          className={`w-full font-black py-4 rounded-xl flex items-center justify-center gap-2 hover:scale-[1.01] transition-all uppercase tracking-wider text-sm cursor-pointer ${theme.primaryCta}`}
                          style={s.primaryCtaStyle}
                        >
                          <FileText size={18} />
                          Request Bill
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Cart Summary Bar */}
      <AnimatePresence>
        {cartItems.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 100 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 100 }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            onClick={() => navigate('/cart')}
            className={`fixed bottom-6 left-4 sm:left-6 right-20 z-40 border rounded-2xl p-3.5 sm:p-4 shadow-[0_8px_32px_rgba(0,0,0,0.4)] backdrop-blur-xl flex items-center justify-between cursor-pointer transition-all group ${theme.cartBarBg}`}
            style={s.cartBarStyle}
          >
            <div className="flex items-center gap-3">
              <div className={`p-2.5 rounded-xl group-hover:scale-110 transition-transform ${theme.cartBadge}`} style={s.cartBadgeStyle}>
                <ShoppingCart size={20} strokeWidth={2} />
              </div>
              <div>
                <motion.p 
                  key={cartCount}
                  initial={{ scale: 0.8, opacity: 0.5 }}
                  animate={{ scale: 1, opacity: 1 }}
                  className="text-sm font-black"
                >
                  {cartCount} Item{cartCount > 1 ? 's' : ''}
                </motion.p>
                <p className="text-xs opacity-70 font-medium">Added to Cart</p>
              </div>
            </div>

            <div className="flex items-center gap-4 sm:gap-5">
              <div className="text-right">
                <motion.p 
                  key={cartTotal}
                  initial={{ scale: 0.9 }}
                  animate={{ scale: 1 }}
                  className="text-lg font-black text-amber-400"
                  style={s.priceStyle}
                >
                  ₹{cartTotal}
                </motion.p>
                <p className="text-[10px] opacity-60 font-bold uppercase tracking-wider">Subtotal</p>
              </div>
              <div className={`font-black text-xs px-4 py-2.5 rounded-xl flex items-center gap-1.5 transition-all ${theme.primaryCta}`} style={s.primaryCtaStyle}>
                <span>View Cart</span>
                <span className="font-serif">→</span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Report an Issue Modal */}
      <AnimatePresence>
        {showReportModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/85 z-[120] flex items-end sm:items-center justify-center backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ y: 50, scale: 0.95 }}
              animate={{ y: 0, scale: 1 }}
              exit={{ y: 50, scale: 0.95 }}
              className={`border rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[90vh] ${theme.modalBg}`}
              style={s.modalStyle}
            >
              {/* Modal Header */}
              <div className="px-6 py-5 border-b border-current/10 flex justify-between items-center">
                <h3 className="text-lg font-serif font-black tracking-wide flex items-center gap-2">
                  <Flag className="text-red-500" size={18} />
                  Report an Issue
                </h3>
                <button 
                  onClick={() => {
                    setShowReportModal(false);
                    setReportStep('type');
                    setSelectedItems([]);
                    setSelectedChip('');
                    setReportDescription('');
                  }}
                  className={`p-1.5 rounded-full transition-colors cursor-pointer ${theme.secondaryCta}`}
                  style={s.secondaryCtaStyle}
                >
                  <X size={18} />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-6 overflow-y-auto space-y-6 flex-1">
                {reportStep === 'type' && (
                  <div className="space-y-4">
                    <p className={`text-sm font-medium ${theme.cardMuted}`} style={s.cardMutedStyle}>What would you like to report?</p>
                    <button
                      onClick={() => {
                        setSelectedItems([]);
                        setSelectedChip('');
                        setReportDescription('');
                        setReportStep('food');
                      }}
                      className={`w-full text-left p-4 border rounded-xl transition-all flex items-center justify-between group cursor-pointer ${theme.modalSurface}`}
                      style={s.modalSurfaceStyle}
                    >
                      <span className="font-bold flex items-center gap-3">
                        <span className="text-xl">🍽️</span> Regarding Food
                      </span>
                      <span className="opacity-60 font-serif">→</span>
                    </button>
                    <button
                      onClick={() => {
                        setSelectedItems([]);
                        setSelectedChip('');
                        setReportDescription('');
                        setReportStep('other');
                      }}
                      className={`w-full text-left p-4 border rounded-xl transition-all flex items-center justify-between group cursor-pointer ${theme.modalSurface}`}
                      style={s.modalSurfaceStyle}
                    >
                      <span className="font-bold flex items-center gap-3">
                        <span className="text-xl">⚠️</span> Other Issue
                      </span>
                      <span className="opacity-60 font-serif">→</span>
                    </button>
                  </div>
                )}

                {reportStep === 'food' && (
                  <div className="space-y-5">
                    <div>
                      <label className="text-xs text-gray-500 font-bold uppercase tracking-wider block mb-2.5">
                        Select Food Items
                      </label>
                      {orderedItems.length === 0 ? (
                        <p className="text-sm text-gray-600 italic">No food items ordered yet in this session.</p>
                      ) : (
                        <div className="grid grid-cols-1 gap-2 max-h-36 overflow-y-auto pr-1">
                          {orderedItems.map(item => {
                            const isChecked = selectedItems.includes(item.name);
                            return (
                              <button
                                key={item.id}
                                onClick={() => {
                                  setSelectedItems(prev => 
                                    isChecked 
                                      ? prev.filter(name => name !== item.name)
                                      : [...prev, item.name]
                                  );
                                }}
                                className={`w-full text-left px-4 py-3 rounded-xl border text-sm font-semibold flex items-center gap-3 transition-all cursor-pointer ${
                                  isChecked 
                                    ? 'bg-red-500/10 border-red-500/30 text-red-400' 
                                    : 'bg-white/5 border-white/5 text-gray-400 hover:bg-white/10 hover:border-white/10'
                                }`}
                              >
                                <span className={`w-4 h-4 rounded border flex items-center justify-center transition-all ${
                                  isChecked ? 'border-red-500 bg-red-500 text-black' : 'border-gray-600'
                                }`}>
                                  {isChecked && <CheckCircle size={12} strokeWidth={3} />}
                                </span>
                                {item.name}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {selectedItems.length > 0 && (
                      <div>
                        <label className="text-xs text-gray-500 font-bold uppercase tracking-wider block mb-2.5">
                          Issue Reason
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {['Food is Cold', 'Too Oily', 'Poor Quality', 'Too Salty', 'Too Spicy', 'Undercooked', 'Overcooked', 'Other'].map(chip => {
                            const isSelected = selectedChip === chip;
                            return (
                              <button
                                key={chip}
                                onClick={() => setSelectedChip(isSelected ? '' : chip)}
                                className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all border cursor-pointer ${
                                  isSelected 
                                    ? 'bg-red-600 border-red-600 text-white shadow-[0_0_10px_rgba(239,68,68,0.3)]' 
                                    : 'bg-white/5 border-white/5 text-gray-400 hover:bg-white/10'
                                }`}
                              >
                                {chip}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {selectedItems.length > 0 && (
                      <div>
                        <label className="text-xs text-gray-500 font-bold uppercase tracking-wider block mb-2.5">
                          {selectedChip && selectedChip !== 'Other'
                            ? 'Additional Details (Optional)'
                            : 'Please Describe Your Problem (Min 10 Characters)'}
                        </label>
                        <textarea
                          value={reportDescription}
                          onChange={(e) => setReportDescription(e.target.value)}
                          placeholder={selectedChip && selectedChip !== 'Other'
                            ? `Optional: add details about "${selectedChip}"...`
                            : 'Please describe your problem in detail (minimum 10 characters)...'}
                          rows={3}
                          className="w-full p-4 bg-white/5 border border-white/10 rounded-xl focus:outline-none focus:ring-1 focus:ring-red-500/50 focus:border-red-500/50 transition-all font-medium placeholder:text-gray-600 text-gray-200 text-sm outline-none resize-none"
                        />
                      </div>
                    )}

                    <div className="flex gap-3 pt-2">
                      <button
                        onClick={() => {
                          setSelectedItems([]);
                          setSelectedChip('');
                          setReportDescription('');
                          setReportStep('type');
                        }}
                        className="flex-1 bg-white/5 hover:bg-white/10 border border-white/10 text-gray-400 font-bold py-3.5 rounded-xl transition-colors uppercase tracking-wider text-xs cursor-pointer"
                      >
                        Back
                      </button>
                      <button
                        onClick={handleReportSubmit}
                        disabled={
                          isSubmittingReport ||
                          selectedItems.length === 0 ||
                          ((!selectedChip || selectedChip === 'Other') && reportDescription.trim().length < 10)
                        }
                        className="flex-1 bg-red-600 hover:bg-red-500 disabled:bg-gray-800 disabled:text-gray-600 disabled:cursor-not-allowed text-white font-black py-3.5 rounded-xl transition-all uppercase tracking-wider text-xs cursor-pointer shadow-[0_4px_12px_rgba(220,38,38,0.2)]"
                      >
                        {isSubmittingReport ? 'Submitting...' : 'Submit Report'}
                      </button>
                    </div>
                  </div>
                )}

                {reportStep === 'other' && (
                  <div className="space-y-5">
                    <div>
                      <label className="text-xs text-gray-500 font-bold uppercase tracking-wider block mb-2.5">
                        Select Concern Type
                      </label>
                      <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto pr-1">
                        {[
                          'Table is dirty', 
                          'Need water', 
                          'Billing issue', 
                          'Staff behavior', 
                          'Restaurant cleanliness', 
                          'Music too loud', 
                          'Seating issue', 
                          'QR code not working', 
                          'Payment problem',
                          'Other'
                        ].map(chip => {
                          const isSelected = selectedChip === chip;
                          return (
                            <button
                              key={chip}
                              onClick={() => setSelectedChip(isSelected ? '' : chip)}
                              className={`px-3 py-2 rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                                isSelected 
                                  ? 'bg-red-600 border-red-600 text-white shadow-[0_0_10px_rgba(239,68,68,0.3)]' 
                                  : 'bg-white/5 border-white/5 text-gray-400 hover:bg-white/10'
                              }`}
                            >
                              {chip}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {selectedChip && (
                      <div>
                        <label className="text-xs text-gray-500 font-bold uppercase tracking-wider block mb-2.5">
                          {selectedChip === 'Other'
                            ? 'Please Describe Your Problem (Min 10 Characters)'
                            : 'Additional Details (Optional)'}
                        </label>
                        <textarea
                          value={reportDescription}
                          onChange={(e) => setReportDescription(e.target.value)}
                          placeholder={selectedChip === 'Other'
                            ? 'Please describe your problem in detail (minimum 10 characters)...'
                            : `Optional: add details about "${selectedChip}"...`}
                          rows={3}
                          className="w-full p-4 bg-white/5 border border-white/10 rounded-xl focus:outline-none focus:ring-1 focus:ring-red-500/50 focus:border-red-500/50 transition-all font-medium placeholder:text-gray-600 text-gray-200 text-sm outline-none resize-none"
                        />
                      </div>
                    )}

                    <div className="flex gap-3 pt-2">
                      <button
                        onClick={() => {
                          setSelectedItems([]);
                          setSelectedChip('');
                          setReportDescription('');
                          setReportStep('type');
                        }}
                        className="flex-1 bg-white/5 hover:bg-white/10 border border-white/10 text-gray-400 font-bold py-3.5 rounded-xl transition-colors uppercase tracking-wider text-xs cursor-pointer"
                      >
                        Back
                      </button>
                      <button
                        onClick={handleReportSubmit}
                        disabled={isSubmittingReport || !selectedChip || (selectedChip === 'Other' && reportDescription.trim().length < 10)}
                        className="flex-1 bg-red-600 hover:bg-red-500 disabled:bg-gray-800 disabled:text-gray-600 disabled:cursor-not-allowed text-white font-black py-3.5 rounded-xl transition-all uppercase tracking-wider text-xs cursor-pointer shadow-[0_4px_12px_rgba(220,38,38,0.2)]"
                      >
                        {isSubmittingReport ? 'Submitting...' : 'Submit Report'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Call Staff Button */}
      <motion.button
        onClick={callStaff}
        whileHover={{ scale: 1.1 }}
        whileTap={{ scale: 0.9 }}
        className={`fixed bottom-6 right-6 z-[90] p-4 font-bold rounded-full shadow-xl hover:scale-[1.05] transition-all flex items-center justify-center cursor-pointer border border-current/20 ${theme.primaryCta}`}
        style={s.primaryCtaStyle}
        title="Call Staff for Assistance"
      >
        <BellRing size={24} />
      </motion.button>
    </div>
  );
};

export default MenuPage;
