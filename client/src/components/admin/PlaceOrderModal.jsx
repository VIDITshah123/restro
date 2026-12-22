import { useState, useEffect, useMemo, useCallback } from 'react';
import { io } from 'socket.io-client';
import api from '../../api';
import { useAuthStore } from '../../store';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X, ShoppingBag, Bike, Utensils, Globe, Plus, Minus,
  Search, Check, Printer, AlertCircle, Sparkles, ChefHat, Leaf, Ruler, Store
} from 'lucide-react';
import {
  getDishSizes,
  getDishPreps,
  getDefaultDishPrep,
  getDishAddons,
  getDishTagOptions,
  getPrepUnitPrice,
  getEffectiveUnitPrice,
  getDisplayBasePrice,
  computeCustomizedUnitTotals,
  formatCustomizationNotes
} from '../../utils/menuCustomization';

const ONLINE_PLATFORMS = ['Zomato', 'Swiggy', 'MagicPin', 'Uber Eats', 'Direct Website', 'Other'];

// Helper to trigger thermal POS KOT print
const triggerThermalKotPrint = ({ orderNumber, kotNumber, tableNumber, items, orderType, notes }) => {
  const printWindow = window.open('', '_blank', 'width=380,height=600');
  if (!printWindow) {
    window.print();
    return;
  }

  const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const today = new Date().toLocaleDateString('en-GB');

  const itemsHtml = items.map(it => `
    <tr style="border-bottom: 1px dashed #ccc;">
      <td style="padding: 6px 0; font-weight: bold; font-size: 14px;">${it.name || it.item?.name}</td>
      <td style="padding: 6px 0; text-align: center; font-size: 14px; font-weight: 800;">${it.quantity}</td>
    </tr>
    ${it.selectedVariants && it.selectedVariants.length > 0 ? `
      <tr>
        <td colspan="2" style="font-size: 11px; color: #555; padding-bottom: 2px;">
          Add-ons: ${it.selectedVariants.map(v => v.name).join(', ')}
        </td>
      </tr>
    ` : ''}
    ${it.notes ? `
      <tr>
        <td colspan="2" style="font-size: 11px; color: #d97706; font-style: italic; padding-bottom: 4px;">
          Note: ${it.notes}
        </td>
      </tr>
    ` : ''}
  `).join('');

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>KOT - ${tableNumber}</title>
        <style>
          @page { size: 80mm auto; margin: 4mm; }
          body {
            font-family: 'Courier New', Courier, monospace;
            width: 72mm;
            margin: 0 auto;
            color: #000;
            font-size: 12px;
            padding: 8px 0;
          }
          .center { text-align: center; }
          .bold { font-weight: bold; }
          .divider { border-top: 1px dashed #000; margin: 6px 0; }
          .double-divider { border-top: 2px dashed #000; margin: 8px 0; }
          table { width: 100%; border-collapse: collapse; }
        </style>
      </head>
      <body>
        <div class="center">
          <h2 style="margin: 0; font-size: 20px;">KITCHEN ORDER TICKET</h2>
          <div class="bold" style="font-size: 16px; margin: 4px 0;">${tableNumber}</div>
          <div style="font-size: 11px;">Type: ${orderType.toUpperCase()} | Date: ${today} ${now}</div>
          ${orderNumber ? `<div style="font-size: 11px;">Order #${orderNumber}</div>` : ''}
        </div>
        <div class="divider"></div>
        <table>
          <thead>
            <tr style="border-bottom: 1px solid #000;">
              <th style="text-align: left; padding: 4px 0;">ITEM</th>
              <th style="text-align: center; padding: 4px 0; width: 40px;">QTY</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHtml}
          </tbody>
        </table>
        ${notes ? `<div class="divider"></div><div style="font-size: 11px;"><strong>Order Note:</strong> ${notes}</div>` : ''}
        <div class="double-divider"></div>
        <div class="center" style="font-size: 10px;">-- CHEF COPY --</div>
        <script>
          window.onload = function() {
            window.print();
            setTimeout(function() { window.close(); }, 500);
          };
        </script>
      </body>
    </html>
  `);
  printWindow.document.close();
};

const PlaceOrderModal = ({ isOpen, onClose, onOrderPlaced, defaultOrderType = 'dine_in', preselectedTableId = null }) => {
  const [orderType, setOrderType] = useState(defaultOrderType === 'platform' ? 'takeaway' : defaultOrderType); // 'dine_in' | 'takeaway' | 'delivery'
  const [tables, setTables] = useState([]);
  const [selectedTableId, setSelectedTableId] = useState('');

  // Online platform states (only relevant when placing direct takeaway/delivery, NOT table orders)
  const [isOnline, setIsOnline] = useState(defaultOrderType === 'platform');
  const [platformPreset, setPlatformPreset] = useState('Swiggy');
  const [customPlatformNote, setCustomPlatformNote] = useState('');
  const [platformCommissions, setPlatformCommissions] = useState({
    Swiggy: 22,
    Zomato: 22,
    MagicPin: 15,
    'Uber Eats': 20
  });
  const [commissionRate, setCommissionRate] = useState(22);
  const [packagingCharge, setPackagingCharge] = useState('');
  const [onlineTaxRate, setOnlineTaxRate] = useState('');
  const [onlineTaxAmount, setOnlineTaxAmount] = useState('');

  // Customer details
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');

  // Menu and Cart
  const [menuItems, setMenuItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [pureVeg, setPureVeg] = useState(false);
  const [onlineDeliveryEnabled, setOnlineDeliveryEnabled] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const { role } = useAuthStore();
  
  // Cart items: keyed by cartKey = `${item.id}_${sortedVariantIds.join('-')}_${notes}`
  const [cart, setCart] = useState({});

  // Dish Customization Modal
  const [customizingItem, setCustomizingItem] = useState(null);
  const [customSize, setCustomSize] = useState(null);
  const [customPrep, setCustomPrep] = useState(null);
  const [customPrepChoice, setCustomPrepChoice] = useState('Regular');
  const [customExtraTags, setCustomExtraTags] = useState([]);
  const [customNoMushroom, setCustomNoMushroom] = useState(false);
  const [customVariants, setCustomVariants] = useState([]); // Array of selected add-on variant objects
  const [customNotes, setCustomNotes] = useState('');
  const [customQty, setCustomQty] = useState(1);

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [mobileTab, setMobileTab] = useState('menu'); // 'menu' | 'cart' on < lg screens

  const fetchInitialData = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [tablesRes, menuRes, catRes, cfgRes] = await Promise.all([
        api.get('/tables'),
        api.get('/menu'),
        api.get('/menu/categories'),
        api.get('/settings/billing-config').catch(() => null)
      ]);
      const nextPureVeg = Boolean(cfgRes?.data?.data?.pureVeg ?? menuRes.data?.pureVeg);
      setPureVeg(nextPureVeg);
      const nextOnlineDelivery = cfgRes?.data?.data?.features?.onlineDelivery !== false;
      setOnlineDeliveryEnabled(nextOnlineDelivery);
      if (cfgRes?.data?.data?.platformCommissions) {
        setPlatformCommissions((prev) => ({ ...prev, ...cfgRes.data.data.platformCommissions }));
      }
      if (!nextOnlineDelivery) {
        setOrderType('dine_in');
        setIsOnline(false);
      }

      const fetchedTables = tablesRes.data.data || [];
      setTables(fetchedTables);
      const rawItems = menuRes.data.data || [];
      setMenuItems(nextPureVeg ? rawItems.filter(m => m.is_veg !== 0) : rawItems);
      const nextCats = catRes.data.data || [];
      setCategories(nextCats);
      setSelectedCategory(prev => (prev === 'All' || nextCats.includes(prev) ? prev : 'All'));

      if (nextPureVeg) {
        setCustomizingItem(prev => (prev && prev.is_veg === 0 ? null : prev));
        setCart(prev => {
          const next = {};
          let changed = false;
          for (const [k, entry] of Object.entries(prev)) {
            if (entry?.item?.is_veg === 0) {
              changed = true;
            } else {
              next[k] = entry;
            }
          }
          return changed ? next : prev;
        });
      }

      if (preselectedTableId) {
        const pre = fetchedTables.find(t => String(t.id) === String(preselectedTableId));
        setSelectedTableId(pre?.merged_with_id ? pre.merged_with_id : preselectedTableId);
      } else {
        const primaryTables = fetchedTables.filter(t => !t.merged_with_id);
        const firstFree = primaryTables.find(t => t.status === 'free' || !t.is_occupied);
        if (firstFree) setSelectedTableId(firstFree.id);
        else if (primaryTables.length > 0) setSelectedTableId(primaryTables[0].id);
      }
    } catch (err) {
      console.error('Failed to load menu or tables:', err);
      setErrorMsg('Failed to load menu or tables data.');
    } finally {
      setLoading(false);
    }
  }, [preselectedTableId]);

  useEffect(() => {
    if (isOpen) {
      // If opened for a specific table from Tables section: lock to dine_in and disable online options
      if (preselectedTableId) {
        setOrderType('dine_in');
        setIsOnline(false);
        setSelectedTableId(preselectedTableId);
      } else if (defaultOrderType === 'platform') {
        setOrderType('takeaway');
        setIsOnline(true);
        setPlatformPreset('Swiggy');
      } else {
        setOrderType(defaultOrderType);
        setIsOnline(false);
      }
      setMobileTab('menu');
      fetchInitialData();
    }
  }, [isOpen, defaultOrderType, preselectedTableId, fetchInitialData]);

  const activePricingPlatform = null;

  useEffect(() => {
    if (!isOnline || preselectedTableId) return;
    setCommissionRate(Number(platformCommissions?.[platformPreset] ?? 0));
  }, [platformPreset, isOnline, preselectedTableId, platformCommissions]);

  useEffect(() => {
    setCart((prev) => {
      let changed = false;
      const next = {};
      for (const [k, entry] of Object.entries(prev)) {
        const totals = computeCustomizedUnitTotals({
          item: entry.item,
          selectedSize: entry.selectedSize || null,
          selectedAddons: entry.selectedAddons || entry.selectedVariants || [],
          platform: activePricingPlatform
        });
        if (totals.unitPrice !== entry.price || totals.unitCost !== entry.cost_price) {
          changed = true;
          next[k] = { ...entry, price: totals.unitPrice, cost_price: totals.unitCost };
        } else {
          next[k] = entry;
        }
      }
      return changed ? next : prev;
    });
  }, [activePricingPlatform]);

  useEffect(() => {
    if (!isOpen) return;
    const handleConfigUpdate = () => fetchInitialData();
    window.addEventListener('restaurantConfigUpdated', handleConfigUpdate);

    const SOCKET_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
    const ns = role === 'waiter' ? '/waiter' : '/admin';
    const socket = io(`${SOCKET_URL}${ns}`);
    socket.on('settings:restaurantUpdated', handleConfigUpdate);
    socket.on('settings:licenseUpdated', handleConfigUpdate);

    return () => {
      window.removeEventListener('restaurantConfigUpdated', handleConfigUpdate);
      socket.disconnect();
    };
  }, [isOpen, role, fetchInitialData]);

  const selectedTable = useMemo(() => {
    return tables.find(t => String(t.id) === String(selectedTableId));
  }, [tables, selectedTableId]);

  const filteredMenuItems = useMemo(() => {
    return menuItems.filter(item => {
      if (!item.is_available) return false;
      if (pureVeg && item.is_veg === 0) return false;
      const matchesCat = selectedCategory === 'All' || item.category === selectedCategory;
      const matchesSearch = !searchQuery.trim() ||
        item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (item.description && item.description.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchesCat && matchesSearch;
    });
  }, [menuItems, selectedCategory, searchQuery, pureVeg]);

  // Open customization modal
  const openCustomizer = (item, presetPrep = 'Regular') => {
    const defaultPrep = getDefaultDishPrep(item);
    setCustomizingItem(item);
    setCustomSize(null);
    setCustomPrep(defaultPrep);
    setCustomPrepChoice(presetPrep);
    setCustomExtraTags([]);
    setCustomNoMushroom(false);
    setCustomVariants([]);
    setCustomNotes('');
    setCustomQty(1);
  };

  // Add customized item to cart
  const confirmCustomization = () => {
    if (!customizingItem) return;
    if (getDishSizes(customizingItem).length > 0 && !customSize) return;
    const { hasPrepOptions } = getDishTagOptions(customizingItem, pureVeg);
    const totals = computeCustomizedUnitTotals({
      item: customizingItem,
      selectedSize: customSize,
      selectedPrep: customPrep,
      selectedAddons: customVariants,
      platform: activePricingPlatform
    });

    const composedCustomNote = formatCustomizationNotes({
      selectedSize: null, // kept structured in note builder below
      selectedPrep: customPrep,
      prepChoice: hasPrepOptions ? customPrepChoice : 'Regular',
      selectedExtraTags: customExtraTags,
      noMushroom: customNoMushroom,
      selectedAddons: [],
      customNote: customNotes
    });

    const sizeKey = customSize ? `sz${customSize.id}` : 'nosz';
    const prepKey = customPrep ? `pr${customPrep.id}` : 'nopr';
    const addonIdKey = customVariants.map(v => v.id).sort().join('-');
    const cartKey = `${customizingItem.id}_${sizeKey}_${prepKey}_${addonIdKey}_${composedCustomNote}`;

    const selectedVariantsForPrint = [
      ...(customSize ? [customSize] : []),
      ...(customPrep ? [customPrep] : []),
      ...customVariants
    ];

    setCart(prev => {
      const current = prev[cartKey];
      const newQty = (current ? current.quantity : 0) + customQty;
      return {
        ...prev,
        [cartKey]: {
          key: cartKey,
          item: customizingItem,
          selectedSize: customSize,
          selectedPrep: customPrep,
          selectedAddons: customVariants,
          selectedVariants: selectedVariantsForPrint,
          prepChoice: hasPrepOptions ? customPrepChoice : 'Regular',
          extraTags: customExtraTags,
          noMushroom: customNoMushroom,
          notes: composedCustomNote,
          price: totals.unitPrice,
          cost_price: totals.unitCost,
          quantity: newQty
        }
      };
    });

    setCustomizingItem(null);
  };

  // Quick add (opens customizer when sizes or add-ons exist)
  const handleQuickAdd = (item) => {
    if (item.variants && item.variants.length > 0) {
      openCustomizer(item);
      return;
    }

    const totals = computeCustomizedUnitTotals({
      item,
      selectedSize: null,
      selectedAddons: [],
      platform: activePricingPlatform
    });

    const cartKey = `${item.id}_nosz__`;
    setCart(prev => {
      const current = prev[cartKey] || {
        key: cartKey,
        item,
        selectedSize: null,
        selectedAddons: [],
        selectedVariants: [],
        prepChoice: 'Regular',
        notes: '',
        price: totals.unitPrice,
        cost_price: totals.unitCost,
        quantity: 0
      };
      return {
        ...prev,
        [cartKey]: {
          ...current,
          price: totals.unitPrice,
          cost_price: totals.unitCost,
          quantity: current.quantity + 1
        }
      };
    });
  };

  const handleUpdateQuantity = (cartKey, delta) => {
    setCart(prev => {
      const current = prev[cartKey];
      if (!current) return prev;
      const newQty = current.quantity + delta;
      if (newQty <= 0) {
        const next = { ...prev };
        delete next[cartKey];
        return next;
      }
      return {
        ...prev,
        [cartKey]: { ...current, quantity: newQty }
      };
    });
  };

  const handleUpdateNotes = (cartKey, notes) => {
    setCart(prev => {
      if (!prev[cartKey]) return prev;
      return {
        ...prev,
        [cartKey]: { ...prev[cartKey], notes }
      };
    });
  };

  const handleUpdateItemPrice = (cartKey, nextPriceRaw) => {
    const parsed = nextPriceRaw === '' ? 0 : Math.max(0, parseFloat(nextPriceRaw) || 0);
    setCart(prev => {
      if (!prev[cartKey]) return prev;
      return {
        ...prev,
        [cartKey]: { ...prev[cartKey], price: parsed }
      };
    });
  };

  const cartList = Object.values(cart);
  const cartTotal = cartList.reduce((sum, entry) => sum + ((Number(entry.price) || 0) * entry.quantity), 0);
  const isOnlineDispatch = !preselectedTableId && isOnline;
  const parsedPackaging = isOnlineDispatch ? Math.max(0, parseFloat(packagingCharge) || 0) : 0;
  const parsedTaxRate = isOnlineDispatch ? Math.max(0, parseFloat(onlineTaxRate) || 0) : 0;
  const computedTaxFromRate = parsedTaxRate > 0 ? parseFloat((((cartTotal + parsedPackaging) * parsedTaxRate) / 100).toFixed(2)) : 0;
  const parsedTaxAmount = isOnlineDispatch
    ? (onlineTaxAmount !== '' ? Math.max(0, parseFloat(onlineTaxAmount) || 0) : computedTaxFromRate)
    : 0;
  const grossOrderTotal = parseFloat((cartTotal + parsedPackaging + parsedTaxAmount).toFixed(2));
  const effectiveCommissionRate = isOnlineDispatch ? Math.max(0, Math.min(100, Number(commissionRate) || 0)) : 0;
  const estimatedCommissionAmt = parseFloat(((grossOrderTotal * effectiveCommissionRate) / 100).toFixed(2));
  const estimatedNetPayout = parseFloat(Math.max(0, grossOrderTotal - estimatedCommissionAmt).toFixed(2));

  // Submit order with printKot flag (Task 6)
  const handleOrderSubmission = async ({ printKot = false } = {}) => {
    setErrorMsg('');

    if (cartList.length === 0) {
      setErrorMsg('Please select at least one item.');
      return;
    }

    if (orderType === 'dine_in' && !selectedTableId) {
      setErrorMsg('Please select a dining table.');
      return;
    }

    if (orderType === 'delivery' && !customerAddress.trim()) {
      setErrorMsg('Please enter a delivery address for Free Home Delivery.');
      return;
    }

    setSubmitting(true);

    try {
      let finalPlatform = '';
      if (isOnline && !preselectedTableId) {
        finalPlatform = platformPreset === 'Other' ? (customPlatformNote || 'Online') : platformPreset;
        if (customPlatformNote && platformPreset !== 'Other') {
          finalPlatform += ` (${customPlatformNote})`;
        }
      }

      const orderPayload = {
        tableId: orderType === 'dine_in' ? selectedTableId : null,
        orderType,
        isOnline: preselectedTableId ? false : isOnline,
        onlinePlatform: finalPlatform,
        platformCommissionRate: preselectedTableId || !isOnline ? 0 : effectiveCommissionRate,
        packagingCharge: parsedPackaging,
        taxAmount: parsedTaxAmount,
        taxRate: parsedTaxRate,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerAddress: customerAddress.trim(),
        items: cartList.map(entry => {
          const composedNotes = [];
          if (entry.selectedSize?.name) {
            composedNotes.push(`Size: ${entry.selectedSize.name}`);
          }
          const addonsList = entry.selectedAddons || (entry.selectedVariants || []).filter(v => (v.variant_type || 'addon') !== 'size');
          if (addonsList.length > 0) {
            composedNotes.push(`Add-ons: ${addonsList.map(v => v.name).join(', ')}`);
          }
          if (entry.notes) {
            composedNotes.push(entry.notes);
          }
          return {
            menuItemId: entry.item.id,
            quantity: entry.quantity,
            price: entry.price,
            costPrice: entry.cost_price || 0,
            specialNotes: composedNotes.join(' | ')
          };
        })
      };

      const res = await api.post('/orders', orderPayload);
      if (res.data.success) {
        const orderData = res.data.data;
        const targetTableName = selectedTable ? selectedTable.table_number : `Table ${selectedTableId}`;

        // If printKot is requested, trigger thermal KOT print
        if (printKot) {
          triggerThermalKotPrint({
            orderNumber: orderData?.order_number,
            kotNumber: orderData?.kot_number,
            tableNumber: orderType === 'dine_in' ? targetTableName : (orderType === 'takeaway' ? 'Takeaway' : 'Delivery'),
            items: cartList,
            orderType,
            notes: customerName ? `Customer: ${customerName}` : ''
          });
        }

        setCart({});
        setCustomerName('');
        setCustomerPhone('');
        setCustomerAddress('');
        setIsOnline(false);
        setCustomPlatformNote('');
        setPackagingCharge('');
        setOnlineTaxRate('');
        setOnlineTaxAmount('');
        if (onOrderPlaced) onOrderPlaced(res.data.data);
        onClose();
      }
    } catch (err) {
      console.error('Order creation failed:', err);
      if (err.response?.data?.code === 'PURE_VEG_BLOCKED') {
        fetchInitialData();
      }
      setErrorMsg(err.response?.data?.message || 'Failed to place order.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-0 sm:p-4 md:p-6"
        onClick={onClose}
      >
        <motion.div
          initial={{ scale: 0.95, opacity: 0, y: 15 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.95, opacity: 0, y: 15 }}
          transition={{ type: 'spring', stiffness: 320, damping: 28 }}
          className="bg-[#0f0f0f] border border-amber-500/20 rounded-none sm:rounded-3xl shadow-[0_0_50px_rgba(0,0,0,0.9)] max-w-6xl w-full h-full sm:h-[92vh] sm:max-h-[92vh] flex flex-col overflow-hidden relative"
          onClick={e => e.stopPropagation()}
        >
          {/* Header */}
          <div className="bg-[#141414] border-b border-white/5 px-4 sm:px-6 py-3.5 sm:py-5 flex justify-between items-center shrink-0 gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse shrink-0"></span>
                <h2 className="text-lg sm:text-xl font-serif font-black text-white truncate">
                  {preselectedTableId ? `Order for ${selectedTable?.table_number || `Table #${preselectedTableId}`}` : 'Create New Order'}
                </h2>
                {pureVeg && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-bold shrink-0">
                    <Leaf size={10} className="text-emerald-400" />
                    Pure Veg
                  </span>
                )}
              </div>
              <p className="text-[10px] sm:text-xs text-gray-500 uppercase tracking-widest mt-0.5 truncate">
                {preselectedTableId
                  ? 'Table Dining Order (Dine-In)'
                  : isOnline
                    ? `${platformPreset} Delivery App Pricing Active (${effectiveCommissionRate}% Commission)`
                    : 'Order Dispatch (Dine-In, Takeaway, Delivery & Swiggy / Zomato)'}
              </p>
            </div>
            <button
              onClick={onClose}
              className="text-gray-400 hover:text-white bg-white/5 hover:bg-white/10 rounded-full p-2 transition-colors cursor-pointer shrink-0"
            >
              <X size={18} />
            </button>
          </div>

          {/* Mobile / Tablet 2-Tab Switcher (< lg) */}
          <div className="lg:hidden grid grid-cols-2 gap-1.5 p-2 bg-[#111111] border-b border-white/10 shrink-0">
            <button
              type="button"
              onClick={() => setMobileTab('menu')}
              className={`py-2 px-3 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
                mobileTab === 'menu'
                  ? 'bg-amber-500 text-black'
                  : 'bg-white/5 text-gray-400 hover:text-white'
              }`}
            >
              Browse Menu
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('cart')}
              className={`py-2 px-3 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                mobileTab === 'cart'
                  ? 'bg-amber-500 text-black'
                  : 'bg-white/5 text-gray-400 hover:text-white'
              }`}
            >
              <span>Order & Cart</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                mobileTab === 'cart' ? 'bg-black/20 text-black' : 'bg-amber-500/20 text-amber-400'
              }`}>
                {cartList.reduce((s, e) => s + e.quantity, 0)}
              </span>
            </button>
          </div>

          {/* Modal Body: Left menu list, Right order details & cart */}
          <div className="flex-1 min-h-0 overflow-hidden grid grid-cols-1 lg:grid-cols-12">

            {/* Left 7 cols: Menu browser */}
            <div className={`lg:col-span-7 ${mobileTab === 'menu' ? 'flex' : 'hidden'} lg:flex flex-col border-b lg:border-b-0 lg:border-r border-white/5 min-h-0 overflow-hidden`}>

              {/* Search & Categories Bar */}
              <div className="p-3 sm:p-4 border-b border-white/5 space-y-2.5 bg-[#0c0c0c] shrink-0">
                <div className="relative">
                  <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
                  <input
                    type="text"
                    placeholder="Search dishes or add-ons..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="w-full bg-[#161616] border border-white/10 rounded-xl pl-10 pr-8 py-2.5 text-sm text-gray-200 placeholder-gray-600 outline-none focus:border-amber-500/50"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                {/* Category Pills (supports string[] and object[] formats) */}
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('All')}
                    className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer ${
                      selectedCategory === 'All'
                        ? 'bg-amber-500 text-black shadow-md'
                        : 'bg-white/5 border border-white/10 text-gray-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    All Items
                  </button>
                  {categories.map((cat, idx) => {
                    const catName = typeof cat === 'string' ? cat : (cat?.name || '');
                    if (!catName) return null;
                    return (
                      <button
                        key={cat?.id || `${catName}-${idx}`}
                        type="button"
                        onClick={() => setSelectedCategory(catName)}
                        className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer ${
                          selectedCategory === catName
                            ? 'bg-amber-500 text-black shadow-md'
                            : 'bg-white/5 border border-white/10 text-gray-300 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {catName}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dish List */}
              <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2">
                {activePricingPlatform && (
                  <div className="px-3 py-2 rounded-xl bg-blue-500/10 border border-blue-500/25 flex items-center justify-between gap-2 text-xs">
                    <span className="text-blue-300 font-bold">
                      Showing {activePricingPlatform} catalog pricing
                    </span>
                    <span className="text-[10px] text-blue-200/80 uppercase font-bold tracking-wider">
                      Commission {effectiveCommissionRate}%
                    </span>
                  </div>
                )}
                {loading ? (
                  <div className="py-20 text-center text-gray-500 animate-pulse text-sm">
                    Loading menu dishes...
                  </div>
                ) : filteredMenuItems.length === 0 ? (
                  <div className="py-20 text-center text-gray-600 text-sm">
                    No dishes found matching your search.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {filteredMenuItems.map(item => {
                    const sizes = getDishSizes(item);
                    const preps = getDishPreps(item);
                    const addons = getDishAddons(item);
                    const { hasPrepOptions, hasJain } = getDishTagOptions(item, pureVeg);
                    const hasVariants = sizes.length > 0 || preps.length > 0 || addons.length > 0;
                    const displayPrice = getDisplayBasePrice(item, activePricingPlatform);
                    const storePrice = getDisplayBasePrice(item, null);
                    const platformDiffers = activePricingPlatform && displayPrice !== storePrice;
                    const cartEntriesForItem = cartList.filter(e => e.item?.id === item.id);
                    const totalInCartQty = cartEntriesForItem.reduce((sum, e) => sum + (e.quantity || 0), 0);
                    return (
                      <div
                        key={item.id}
                        onClick={() => openCustomizer(item)}
                        className={`p-3 rounded-xl border transition-all flex flex-col justify-between gap-2.5 cursor-pointer relative ${
                          totalInCartQty > 0
                            ? 'border-amber-500/70 bg-amber-500/[0.08] shadow-[0_0_20px_rgba(245,158,11,0.12)]'
                            : 'border-white/10 hover:border-amber-500/35 bg-[#141414]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              {totalInCartQty > 0 && (
                                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.85)] shrink-0" title={`${totalInCartQty} in order`} />
                              )}
                              {!pureVeg && (
                                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${item.is_veg ? 'bg-green-500' : 'bg-red-500'}`} />
                              )}
                              <h4 className="font-bold text-sm text-gray-100 leading-snug line-clamp-2">
                                {item.name}
                                {Boolean(item.is_spicy) && (
                                  <span className="ml-1.5 inline-block align-middle text-xs" title="Spicy Dish" aria-label="Spicy Dish">🌶️</span>
                                )}
                                {Boolean(item.is_chef_special) && (
                                  <ChefHat size={13} className="ml-1.5 inline-block align-middle text-amber-400" title="Chef's Special" aria-label="Chef's Special" />
                                )}
                              </h4>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="text-xs text-amber-400 font-mono font-black">
                                {sizes.length > 0 ? 'Select Size' : `₹${displayPrice}`}
                              </span>
                              {totalInCartQty > 0 && (
                                <div className="text-[10px] font-black text-rose-300 bg-rose-500/20 border border-rose-500/35 px-1.5 py-0.5 rounded-full mt-0.5 inline-block">
                                  {totalInCartQty} added
                                </div>
                              )}
                              {sizes.length === 0 && platformDiffers && (
                                <div className="text-[10px] text-gray-500 line-through font-mono">Store ₹{storePrice}</div>
                              )}
                            </div>
                          </div>
                          {item.description && (
                            <p className="text-[11px] text-gray-500 line-clamp-1 mt-0.5">{item.description}</p>
                          )}
                          {cartEntriesForItem.length > 0 && (
                            <div className="mt-1.5 space-y-1 bg-black/40 border border-amber-500/20 rounded-lg px-2 py-1.5">
                              {cartEntriesForItem.map((ce) => {
                                const variantBits = [
                                  ce.selectedSize?.name,
                                  ce.prepChoice && ce.prepChoice !== 'Regular' ? ce.prepChoice : null,
                                  ...(ce.selectedAddons || []).map(a => a.name),
                                  ce.notes ? ce.notes : null
                                ].filter(Boolean);
                                return (
                                  <div key={ce.key} className="text-[10px] text-amber-200 flex items-center justify-between gap-2">
                                    <span className="truncate">
                                      <strong className="text-rose-300 font-mono">{ce.quantity}×</strong>{' '}
                                      {variantBits.length > 0 ? variantBits.join(' · ') : (hasPrepOptions ? 'Regular' : 'Added')}
                                    </span>
                                    <span className="font-mono font-bold text-amber-400 shrink-0">₹{ce.price * ce.quantity}</span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                          {hasVariants && (
                            <div className="flex gap-1 mt-1.5 flex-wrap">
                              {sizes.map(v => (
                                <span key={v.id} className="text-[10px] bg-sky-500/10 text-sky-300 border border-sky-500/20 px-1.5 py-0.5 rounded font-medium">
                                  {v.name} ₹{getEffectiveUnitPrice(v, activePricingPlatform)}
                                </span>
                              ))}
                              {preps.map(v => {
                                const pPrice = getEffectiveUnitPrice(v, activePricingPlatform);
                                return (
                                  <span key={v.id} className="text-[10px] bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 px-1.5 py-0.5 rounded font-medium">
                                    {v.name}{pPrice > 0 ? ` +₹${pPrice}` : ''}{Number(v.is_default) === 1 ? ' ★' : ''}
                                  </span>
                                );
                              })}
                              {addons.map(v => (
                                <span key={v.id} className="text-[10px] bg-purple-500/10 text-purple-300 border border-purple-500/20 px-1.5 py-0.5 rounded">
                                  +{v.name} ₹{getEffectiveUnitPrice(v, activePricingPlatform)}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-white/5" onClick={e => e.stopPropagation()}>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openCustomizer(item, 'Regular')}
                              className="px-2 py-1.5 bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10 rounded-lg text-[11px] font-bold transition-colors flex items-center gap-1 cursor-pointer"
                              title={hasPrepOptions ? 'Choose size, prep, Jain / Half Jain, add-ons & notes' : 'Choose size, prep, add-ons & notes'}
                            >
                              <Sparkles size={11} className="text-amber-400" />
                              Customize
                            </button>
                            {hasJain && (
                              <button
                                type="button"
                                onClick={() => openCustomizer(item, 'Jain')}
                                className="px-2 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/25 rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                                title="Customize as Jain"
                              >
                                Jain
                              </button>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleQuickAdd(item)}
                            className={`px-2.5 py-1.5 border rounded-lg text-[11px] font-black uppercase tracking-wider transition-colors flex items-center gap-1 cursor-pointer shrink-0 ${
                              totalInCartQty > 0
                                ? 'bg-amber-500 text-black border-amber-400 hover:bg-amber-400'
                                : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 border-amber-500/30'
                            }`}
                          >
                            <Plus size={12} /> {sizes.length > 0 ? (totalInCartQty > 0 ? `Size (${totalInCartQty})` : 'Size') : (totalInCartQty > 0 ? `Add (${totalInCartQty})` : 'Add')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  </div>
                )}
              </div>

              {/* Sticky Mobile Review Cart Bar (< lg) */}
              {cartList.length > 0 && (
                <div className="lg:hidden p-3 border-t border-white/10 bg-[#141414] shrink-0">
                  <button
                    type="button"
                    onClick={() => setMobileTab('cart')}
                    className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black text-xs uppercase tracking-wider flex items-center justify-between cursor-pointer shadow-lg"
                  >
                    <span>{cartList.reduce((s, e) => s + e.quantity, 0)} Item(s) in Order</span>
                    <span>Review & Place · ₹{cartTotal} →</span>
                  </button>
                </div>
              )}
            </div>

            {/* Right 5 cols: Order Configurations, Customer & Cart Summary */}
            <div className={`lg:col-span-5 ${mobileTab === 'cart' ? 'flex' : 'hidden'} lg:flex flex-col bg-[#0c0c0c] min-h-0 overflow-hidden`}>
              <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">

                  {/* Task 4: Hide Takeaway, Delivery, Online Options when table is preselected */}
                  {preselectedTableId ? (
                    <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex items-center justify-between">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-wider text-amber-500 block">
                          Table Order Only
                        </span>
                        <span className="text-base font-black text-gray-100">
                          {selectedTable?.table_number || `Table #${preselectedTableId}`}
                        </span>
                      </div>
                      <span className="text-[10px] bg-amber-500/20 text-amber-400 px-2.5 py-1 rounded-lg font-black uppercase tracking-wider border border-amber-500/30">
                        Dine-In Locked
                      </span>
                    </div>
                  ) : (
                    <>
                      {/* Order Type Selection for non-table direct orders */}
                      {onlineDeliveryEnabled && (
                      <div>
                        <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-2">
                          Order Channel
                        </label>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <button
                            type="button"
                            onClick={() => { setOrderType('dine_in'); setIsOnline(false); }}
                            className={`p-2.5 rounded-xl border flex flex-col items-center gap-1.5 transition-all cursor-pointer ${
                              orderType === 'dine_in' && !isOnline
                                ? 'bg-amber-500/20 border-amber-500 text-amber-400 shadow-sm'
                                : 'bg-[#141414] border-white/5 text-gray-400 hover:text-gray-200'
                            }`}
                          >
                            <Utensils size={16} />
                            <span className="text-[11px] font-bold">Dine-In</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => { setOrderType('takeaway'); setIsOnline(false); }}
                            className={`p-2.5 rounded-xl border flex flex-col items-center gap-1.5 transition-all cursor-pointer ${
                              orderType === 'takeaway' && !isOnline
                                ? 'bg-amber-500/20 border-amber-500 text-amber-400 shadow-sm'
                                : 'bg-[#141414] border-white/5 text-gray-400 hover:text-gray-200'
                            }`}
                          >
                            <ShoppingBag size={16} />
                            <span className="text-[11px] font-bold">Takeaway</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => { setOrderType('delivery'); setIsOnline(false); }}
                            className={`p-2.5 rounded-xl border flex flex-col items-center gap-1.5 transition-all cursor-pointer ${
                              orderType === 'delivery' && !isOnline
                                ? 'bg-amber-500/20 border-amber-500 text-amber-400 shadow-sm'
                                : 'bg-[#141414] border-white/5 text-gray-400 hover:text-gray-200'
                            }`}
                          >
                            <Bike size={16} />
                            <span className="text-[11px] font-bold">Own Delivery</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setOrderType('takeaway');
                              setIsOnline(true);
                              if (!['Swiggy', 'Zomato', 'MagicPin', 'Uber Eats'].includes(platformPreset)) {
                                setPlatformPreset('Swiggy');
                              }
                            }}
                            className={`p-2.5 rounded-xl border flex flex-col items-center gap-1.5 transition-all cursor-pointer ${
                              isOnline
                                ? 'bg-blue-500/20 border-blue-500 text-blue-300 shadow-sm'
                                : 'bg-[#141414] border-white/5 text-gray-400 hover:text-gray-200'
                            }`}
                          >
                            <Globe size={16} />
                            <span className="text-[11px] font-bold text-center leading-tight">Swiggy / Zomato</span>
                          </button>
                        </div>
                      </div>
                      )}

                      {/* If Dine-In and not preselected, show Table Picker */}
                      {orderType === 'dine_in' && (
                        <div>
                          <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                            Select Dining Table
                          </label>
                          <select
                            value={selectedTableId}
                            onChange={e => setSelectedTableId(e.target.value)}
                            className="w-full bg-[#161616] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                          >
                            {tables.filter(t => !t.merged_with_id).map(t => {
                              const mergedChildren = tables.filter(c => c.merged_with_id === t.id);
                              const mergedLabel = mergedChildren.length > 0
                                ? ` [+ ${mergedChildren.map(c => c.table_number).join(', ')}]`
                                : '';
                              return (
                                <option key={t.id} value={t.id}>
                                  {t.table_number}{mergedLabel} ({t.status || 'free'})
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      )}

                      {/* Online Platform Details (ONLY shown when Swiggy / Zomato channel is active) */}
                      {onlineDeliveryEnabled && isOnline && (
                      <div className="bg-[#141414] border border-blue-500/25 rounded-2xl p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Globe size={15} className="text-blue-400" />
                            <span className="text-xs font-bold text-blue-200 uppercase tracking-wider">
                              Delivery App Platform &amp; Commission
                            </span>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          {ONLINE_PLATFORMS.map(p => (
                            <button
                              key={p}
                              type="button"
                              onClick={() => setPlatformPreset(p)}
                              className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                                platformPreset === p
                                  ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40 font-bold'
                                  : 'bg-white/5 text-gray-400 hover:text-white'
                              }`}
                            >
                              {p}
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            placeholder="Order ID (e.g. #SWG-9214)"
                            value={customPlatformNote}
                            onChange={e => setCustomPlatformNote(e.target.value)}
                            className="bg-[#181818] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-gray-200 outline-none focus:border-blue-500/50"
                          />
                          <div className="flex items-center bg-[#181818] border border-white/10 rounded-lg px-2.5 py-1.5 gap-1.5">
                            <span className="text-[10px] font-bold text-gray-400 uppercase shrink-0">Comm %</span>
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.5"
                              value={commissionRate}
                              onChange={e => setCommissionRate(e.target.value)}
                              className="w-full bg-transparent text-xs font-bold text-blue-300 outline-none text-right"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="flex items-center bg-[#181818] border border-white/10 rounded-lg px-2.5 py-1.5 gap-1.5">
                            <span className="text-[10px] font-bold text-gray-400 uppercase shrink-0">Packaging ₹</span>
                            <input
                              type="number"
                              min="0"
                              step="1"
                              placeholder="0"
                              value={packagingCharge}
                              onChange={e => setPackagingCharge(e.target.value)}
                              className="w-full bg-transparent text-xs font-bold text-amber-300 outline-none text-right"
                            />
                          </div>
                          <div className="flex items-center bg-[#181818] border border-white/10 rounded-lg px-2.5 py-1.5 gap-1.5">
                            <span className="text-[10px] font-bold text-gray-400 uppercase shrink-0">Tax %</span>
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.5"
                              placeholder="0"
                              value={onlineTaxRate}
                              onChange={e => {
                                setOnlineTaxRate(e.target.value);
                                setOnlineTaxAmount('');
                              }}
                              className="w-full bg-transparent text-xs font-bold text-amber-300 outline-none text-right"
                            />
                          </div>
                        </div>
                        <div className="flex items-center bg-[#181818] border border-white/10 rounded-lg px-2.5 py-1.5 gap-1.5">
                          <span className="text-[10px] font-bold text-gray-400 uppercase shrink-0">Or Exact Tax Amount ₹</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder={computedTaxFromRate > 0 ? `${computedTaxFromRate.toFixed(2)} (from ${parsedTaxRate}%)` : '0'}
                            value={onlineTaxAmount}
                            onChange={e => {
                              setOnlineTaxAmount(e.target.value);
                              if (e.target.value !== '') setOnlineTaxRate('');
                            }}
                            className="w-full bg-transparent text-xs font-bold text-amber-300 outline-none text-right"
                          />
                        </div>
                        {grossOrderTotal > 0 && (
                          <div className="rounded-xl bg-blue-500/10 border border-blue-500/20 p-2.5 text-[11px] space-y-1">
                            <div className="flex justify-between text-gray-300">
                              <span>Items Subtotal</span>
                              <span className="font-mono font-bold">₹{cartTotal.toFixed(2)}</span>
                            </div>
                            {parsedPackaging > 0 && (
                              <div className="flex justify-between text-gray-300">
                                <span>Packaging Charges</span>
                                <span className="font-mono font-bold">+₹{parsedPackaging.toFixed(2)}</span>
                              </div>
                            )}
                            {parsedTaxAmount > 0 && (
                              <div className="flex justify-between text-gray-300">
                                <span>Taxes{parsedTaxRate > 0 ? ` (${parsedTaxRate}%)` : ''}</span>
                                <span className="font-mono font-bold">+₹{parsedTaxAmount.toFixed(2)}</span>
                              </div>
                            )}
                            <div className="flex justify-between text-blue-200 font-bold pt-1 border-t border-blue-500/15">
                              <span>{platformPreset} Customer Bill</span>
                              <span className="font-mono font-bold">₹{grossOrderTotal.toFixed(2)}</span>
                            </div>
                            <div className="flex justify-between text-rose-300">
                              <span>Platform Commission ({effectiveCommissionRate}%)</span>
                              <span className="font-mono font-bold">-₹{estimatedCommissionAmt.toFixed(2)}</span>
                            </div>
                            <div className="flex justify-between text-emerald-300 font-black pt-1 border-t border-blue-500/20">
                              <span>Net Store Payout</span>
                              <span className="font-mono">₹{estimatedNetPayout.toFixed(2)}</span>
                            </div>
                          </div>
                        )}
                      </div>
                      )}
                    </>
                  )}

                  {/* Customer Information (Optional for dine-in, required for delivery) */}
                  <div className="bg-[#141414] border border-white/5 rounded-2xl p-3.5 space-y-2.5">
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block">
                      Customer Details {orderType === 'delivery' && <span className="text-amber-500">*</span>}
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="Guest Name"
                        value={customerName}
                        onChange={e => setCustomerName(e.target.value)}
                        className="bg-[#181818] border border-white/10 rounded-lg px-3 py-2 text-xs text-gray-200 outline-none focus:border-amber-500/50"
                      />
                      <input
                        type="tel"
                        placeholder="Phone Number"
                        value={customerPhone}
                        onChange={e => setCustomerPhone(e.target.value)}
                        className="bg-[#181818] border border-white/10 rounded-lg px-3 py-2 text-xs text-gray-200 outline-none focus:border-amber-500/50"
                      />
                    </div>
                    {orderType === 'delivery' && (
                      <input
                        type="text"
                        placeholder="Complete Delivery Address *"
                        value={customerAddress}
                        onChange={e => setCustomerAddress(e.target.value)}
                        className="w-full bg-[#181818] border border-amber-500/30 rounded-lg px-3 py-2 text-xs text-gray-200 outline-none focus:border-amber-500/50"
                      />
                    )}
                  </div>

                  {/* Cart Items List */}
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                        Order Items ({cartList.reduce((s, e) => s + e.quantity, 0)})
                      </span>
                      {cartList.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setCart({})}
                          className="text-[10px] text-red-400/80 hover:text-red-400 font-bold uppercase transition-colors"
                        >
                          Clear All
                        </button>
                      )}
                    </div>

                    {cartList.length === 0 ? (
                      <div className="p-8 text-center bg-[#141414] border border-white/5 rounded-2xl text-gray-600 text-xs">
                        No dishes added to order yet.
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                        {cartList.map(entry => (
                          <div
                            key={entry.key}
                            className="p-3 bg-[#141414] border border-white/5 rounded-xl space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  {!pureVeg && (
                                    <span className={`w-2 h-2 rounded-full shrink-0 ${entry.item.is_veg ? 'bg-green-500' : 'bg-red-500'}`} />
                                  )}
                                  <span className="text-xs font-bold text-gray-200 truncate">{entry.item.name}</span>
                                </div>
                                {entry.selectedSize && (
                                  <div className="text-[10px] text-sky-400 font-semibold pl-3.5">
                                    Size: {entry.selectedSize.name}
                                  </div>
                                )}
                                {(entry.selectedAddons?.length > 0 || (entry.selectedVariants && entry.selectedVariants.some(v => (v.variant_type || 'addon') !== 'size'))) && (
                                  <div className="text-[10px] text-purple-400 font-medium pl-3.5">
                                    + {(entry.selectedAddons || entry.selectedVariants.filter(v => (v.variant_type || 'addon') !== 'size')).map(v => v.name).join(', ')}
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <div className="flex items-center bg-[#1f1f1f] border border-white/10 rounded-lg p-0.5">
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateQuantity(entry.key, -1)}
                                    className="w-5 h-5 flex items-center justify-center text-gray-400 hover:text-white"
                                  >
                                    <Minus size={11} />
                                  </button>
                                  <span className="w-5 text-center text-xs font-bold text-amber-400 font-mono">
                                    {entry.quantity}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateQuantity(entry.key, 1)}
                                    className="w-5 h-5 flex items-center justify-center text-gray-400 hover:text-white"
                                  >
                                    <Plus size={11} />
                                  </button>
                                </div>
                                <div className="flex items-center bg-[#1f1f1f] border border-white/10 rounded-lg px-1.5 py-0.5 gap-0.5" title="Edit unit price for this order">
                                  <span className="text-[10px] text-gray-400">₹</span>
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={entry.price}
                                    onChange={e => handleUpdateItemPrice(entry.key, e.target.value)}
                                    className="w-12 bg-transparent text-xs font-mono font-bold text-amber-300 outline-none text-right"
                                  />
                                </div>
                                <span className="text-xs font-mono font-bold text-gray-200 w-14 text-right">
                                  ₹{(entry.price * entry.quantity).toFixed(0)}
                                </span>
                              </div>
                            </div>

                            {/* Task 3: Editable special note per item */}
                            <input
                              type="text"
                              placeholder="Special instruction (e.g. less oil, extra spicy)..."
                              value={entry.notes || ''}
                              onChange={e => handleUpdateNotes(entry.key, e.target.value)}
                              className="w-full bg-[#0d0d0d] border border-white/5 rounded-lg px-2.5 py-1 text-[11px] text-gray-300 placeholder-gray-600 outline-none focus:border-amber-500/40"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {errorMsg && (
                    <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-xs">
                      <AlertCircle size={14} className="shrink-0" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                </div>

                {/* Modal Footer — stacked neatly so action buttons never clip on any width */}
                <div className="p-3.5 sm:p-4 border-t border-white/10 bg-[#121212] flex flex-col gap-3 shrink-0">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="text-[11px] text-gray-400 uppercase tracking-widest font-bold block">
                        {isOnline && !preselectedTableId ? `${platformPreset} Order Total` : 'Order Subtotal'}
                      </span>
                      {isOnline && !preselectedTableId && grossOrderTotal > 0 && (
                        <span className="text-[10px] text-emerald-400 font-bold">
                          Net Payout after {effectiveCommissionRate}% comm: ₹{estimatedNetPayout.toFixed(2)}
                        </span>
                      )}
                    </div>
                    <span className="text-xl sm:text-2xl font-black text-amber-500 font-mono">₹{grossOrderTotal.toFixed(2)}</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full">
                    {/* Place Order & Hold Table */}
                    <button
                      type="button"
                      disabled={submitting || cartList.length === 0}
                      onClick={() => handleOrderSubmission({ printKot: false })}
                      className="w-full py-2.5 px-3 bg-white/10 hover:bg-white/15 text-gray-200 border border-white/10 font-bold text-xs uppercase tracking-wider rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Check size={14} className="text-emerald-400 shrink-0" />
                      <span>{orderType === 'dine_in' ? 'Place Order & Hold' : 'Place Order'}</span>
                    </button>

                    {/* Print KOT & Hold Table */}
                    <button
                      type="button"
                      disabled={submitting || cartList.length === 0}
                      onClick={() => handleOrderSubmission({ printKot: true })}
                      className="w-full py-2.5 px-3 bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-black font-black text-xs uppercase tracking-wider rounded-xl shadow-[0_0_20px_rgba(245,158,11,0.25)] hover:shadow-[0_0_25px_rgba(245,158,11,0.35)] transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Printer size={14} strokeWidth={2.5} className="shrink-0" />
                      <span>{orderType === 'dine_in' ? 'Print KOT & Hold' : 'Print KOT & Place'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

          </div>

          {/* Dish Customization Pop-up Dialog */}
          <AnimatePresence>
            {customizingItem && (() => {
              const sizes = getDishSizes(customizingItem);
              const preps = getDishPreps(customizingItem);
              const addons = getDishAddons(customizingItem);
              const { hasPrepOptions, prepChoices, extraTags } = getDishTagOptions(customizingItem, pureVeg);
              const hasMushroom = customizingItem.name?.toLowerCase().includes('mushroom') || customizingItem.description?.toLowerCase().includes('mushroom');
              const totals = computeCustomizedUnitTotals({
                item: customizingItem,
                selectedSize: customSize,
                selectedPrep: customPrep,
                selectedAddons: customVariants,
                platform: activePricingPlatform
              });

              return (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 bg-black/80 backdrop-blur-md z-60 flex items-end sm:items-center justify-center p-0 sm:p-4"
                onClick={() => setCustomizingItem(null)}
              >
                <motion.div
                  initial={{ scale: 0.94, opacity: 0, y: 20 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.94, opacity: 0, y: 20 }}
                  className="bg-[#141414] border border-amber-500/30 rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 max-w-lg w-full max-h-[88vh] flex flex-col shadow-2xl overflow-hidden"
                  onClick={e => e.stopPropagation()}
                >
                  <div className="flex justify-between items-start border-b border-white/10 pb-3 shrink-0">
                    <div>
                      <div className="flex items-center gap-2">
                        {!pureVeg && (
                          <span className={`w-2.5 h-2.5 rounded-full ${customizingItem.is_veg ? 'bg-green-500' : 'bg-red-500'}`} />
                        )}
                        <h3 className="font-serif font-black text-base text-gray-100 flex items-center gap-2 flex-wrap">
                          <span>{customizingItem.name}</span>
                          {Boolean(customizingItem.is_spicy) && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-sans font-bold bg-red-500/15 border border-red-500/35 text-red-400">
                              🌶️ Spicy
                            </span>
                          )}
                          {Boolean(customizingItem.is_chef_special) && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-sans font-bold bg-amber-500/15 border border-amber-500/35 text-amber-300">
                              <ChefHat size={11} /> Chef&apos;s Special
                            </span>
                          )}
                        </h3>
                      </div>
                      <p className="text-xs text-amber-400/90 font-mono mt-0.5">
                        {totals.sizeRequired
                          ? 'Select a size to see price'
                          : `${activePricingPlatform ? `${activePricingPlatform} Price` : 'Store Price'}: ₹${totals.basePrice}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCustomizingItem(null)}
                      className="text-gray-400 hover:text-white bg-white/5 rounded-full p-1.5"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  <div className="overflow-y-auto flex-1 py-4 space-y-4 pr-1">
                    {/* Step 1: Sizes */}
                    {sizes.length > 0 && (
                      <div>
                        <label className="text-[11px] font-bold text-sky-300 uppercase tracking-wider flex items-center gap-1.5 mb-2">
                          <Ruler size={13} /> Select Size (Required)
                        </label>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {sizes.map(sz => {
                            const selected = customSize?.id === sz.id;
                            const szPrice = getEffectiveUnitPrice(sz, activePricingPlatform);
                            return (
                              <button
                                key={sz.id}
                                type="button"
                                onClick={() => setCustomSize(sz)}
                                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                                  selected
                                    ? 'bg-sky-500/20 border-sky-400 text-sky-200 shadow-sm'
                                    : 'bg-[#1a1a1a] border-white/10 text-gray-300 hover:border-white/25'
                                }`}
                              >
                                <div className="text-xs font-bold">{sz.name}</div>
                                <div className="text-xs font-mono font-black text-amber-400 mt-0.5">₹{szPrice}</div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Step 2: Custom Preparation Preference (Crust / Roti Base / etc.) */}
                    {preps.length > 0 && (sizes.length === 0 || customSize) && (
                      <div>
                        <label className="text-[11px] font-bold text-emerald-300 uppercase tracking-wider block mb-2">
                          Preparation Preference
                        </label>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {preps.map(pr => {
                            const selected = customPrep?.id === pr.id;
                            const prPrice = getPrepUnitPrice(pr, customSize, activePricingPlatform);
                            return (
                              <button
                                key={pr.id}
                                type="button"
                                onClick={() => setCustomPrep(pr)}
                                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                                  selected
                                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 shadow-sm'
                                    : 'bg-[#1a1a1a] border-white/10 text-gray-300 hover:border-white/25'
                                }`}
                              >
                                <div className="text-xs font-bold">{pr.name}</div>
                                {prPrice > 0 && (
                                  <div className="text-xs font-mono font-black text-amber-400 mt-0.5">+₹{prPrice}</div>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Step 2b: Dietary Style (only when Jain / Half Jain tag added) & Extra Tags */}
                    {(hasPrepOptions || extraTags.length > 0 || hasMushroom) && (
                      <div>
                        <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-2">
                          {hasPrepOptions ? (preps.length > 0 ? 'Dietary Style' : 'Preparation / Dietary Style') : 'Item Preferences / Tags'}
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {prepChoices.map(choice => {
                            const selected = customPrepChoice === choice;
                            return (
                              <button
                                key={choice}
                                type="button"
                                onClick={() => setCustomPrepChoice(choice)}
                                className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                                  selected
                                    ? choice === 'Regular'
                                      ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                                      : 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                                    : 'bg-[#1a1a1a] border-white/10 text-gray-400 hover:text-gray-200'
                                }`}
                              >
                                {choice}
                              </button>
                            );
                          })}
                          {extraTags.map(tag => {
                            const selected = customExtraTags.includes(tag);
                            return (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => setCustomExtraTags(prev => selected ? prev.filter(t => t !== tag) : [...prev, tag])}
                                className={`px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                                  selected
                                    ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                                    : 'bg-[#1a1a1a] border-white/10 text-gray-400 hover:text-gray-200'
                                }`}
                              >
                                {tag}
                              </button>
                            );
                          })}
                        </div>
                        {hasMushroom && (
                          <label className="flex items-center gap-2 mt-2.5 px-3 py-2 rounded-xl bg-white/5 border border-white/10 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={customNoMushroom}
                              onChange={e => setCustomNoMushroom(e.target.checked)}
                              className="accent-amber-500"
                            />
                            <span className="text-xs font-semibold text-gray-300">Without Mushroom</span>
                          </label>
                        )}
                      </div>
                    )}

                    {/* Step 3: Add-ons */}
                    {addons.length > 0 && (
                      <div>
                        <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-2">
                          Add-ons / Extras
                        </label>
                        <div className="space-y-1.5">
                          {addons.map(v => {
                            const isSelected = customVariants.some(cv => cv.id === v.id);
                            const vPrice = getEffectiveUnitPrice(v, activePricingPlatform);
                            return (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() => {
                                  setCustomVariants(prev => {
                                    const exists = prev.some(cv => cv.id === v.id);
                                    return exists ? prev.filter(cv => cv.id !== v.id) : [...prev, v];
                                  });
                                }}
                                className={`w-full p-2.5 rounded-xl border text-left flex items-center justify-between text-xs transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-amber-500/15 border-amber-500 text-amber-300'
                                    : 'bg-[#1a1a1a] border-white/10 text-gray-300 hover:border-white/20'
                                }`}
                              >
                                <span className="font-medium">{v.name}</span>
                                <span className="font-mono font-bold text-amber-400">+₹{vPrice}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Step 4: Optional Custom Note */}
                    <div>
                      <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                        Special Note <span className="text-[10px] font-normal text-gray-600">(Optional)</span>
                      </label>
                      <input
                        type="text"
                        placeholder="Write any special kitchen note (optional)..."
                        value={customNotes}
                        onChange={e => setCustomNotes(e.target.value)}
                        className="w-full bg-[#1a1a1a] border border-white/10 rounded-xl px-3 py-2 text-xs text-gray-200 outline-none focus:border-amber-500/50"
                      />
                    </div>
                  </div>

                  {/* Quantity & Confirm */}
                  <div className="flex items-center justify-between pt-3 border-t border-white/10 gap-3 shrink-0">
                    <div className="flex items-center bg-[#1a1a1a] border border-white/10 rounded-xl p-1">
                      <button
                        type="button"
                        onClick={() => setCustomQty(q => Math.max(1, q - 1))}
                        className="w-8 h-8 flex items-center justify-center text-gray-400 hover:text-white"
                      >
                        <Minus size={14} />
                      </button>
                      <span className="w-8 text-center text-sm font-bold text-amber-400 font-mono">
                        {customQty}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCustomQty(q => q + 1)}
                        className="w-8 h-8 flex items-center justify-center text-gray-400 hover:text-white"
                      >
                        <Plus size={14} />
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={totals.sizeRequired}
                      onClick={confirmCustomization}
                      className={`flex-1 py-3 font-black text-xs uppercase tracking-wider rounded-xl transition-all ${
                        totals.sizeRequired
                          ? 'bg-white/10 text-gray-400 cursor-not-allowed'
                          : 'bg-gradient-to-r from-amber-600 to-amber-500 text-black shadow-[0_0_15px_rgba(245,158,11,0.25)] hover:shadow-[0_0_20px_rgba(245,158,11,0.35)] cursor-pointer'
                      }`}
                    >
                      {totals.sizeRequired ? 'Select a Size First' : `Add to Order · ₹${(totals.unitPrice * customQty).toFixed(2)}`}
                    </button>
                  </div>
                </motion.div>
              </motion.div>
              );
            })()}
          </AnimatePresence>

        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default PlaceOrderModal;
