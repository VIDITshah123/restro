import { useState, useEffect, useCallback, useRef } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import api from '../../api';
import { Upload, X, Image as ImageIcon, Download, FileSpreadsheet, Leaf, AlertTriangle, Palette, Eye, EyeOff, Truck, Ruler, Pencil, Trash2, RotateCcw, Plus } from 'lucide-react';
import * as XLSX from 'xlsx';
import { MENU_THEME_LIST, getMenuTheme, isLightColor, normalizeHex } from '../../utils/menuThemes';
import {
  getDishSizes,
  getDishPreps,
  getDishAddons,
  parseSizePricesMap,
  serializeVariantsForSheet,
  parseVariantsFromSheet
} from '../../utils/menuCustomization';

const MenuManagementPage = () => {
  const outletContext = useOutletContext() || {};
  const [searchParams, setSearchParams] = useSearchParams();
  const maxMenuLimit = outletContext.license?.limits?.maxMenuItems ?? null;
  const usedMenuCount = outletContext.usage?.menuItems ?? null;
  const [pureVeg, setPureVeg] = useState(Boolean(outletContext.pureVeg));
  const [dietaryMode, setDietaryMode] = useState(outletContext.dietaryMode || (outletContext.pureVeg ? 'pure_veg' : 'all'));
  const [menu, setMenu] = useState([]);
  const [categories, setCategories] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [draggedCatIndex, setDraggedCatIndex] = useState(null);
  const [editingItem, setEditingItem] = useState(null);
  const [variantPanelItem, setVariantPanelItem] = useState(null);
  const [variants, setVariants] = useState([]);
  const [variantForm, setVariantForm] = useState({
    name: '',
    variant_type: 'addon',
    price: '',
    swiggy_price: '',
    zomato_price: '',
    cost_price: '',
    is_default: false,
    size_prices: {}
  });
  const [isDesignModalOpen, setIsDesignModalOpen] = useState(false);
  const [menuShowPhotos, setMenuShowPhotos] = useState(true);
  const [menuTheme, setMenuTheme] = useState('midnight_gold');
  const [customThemes, setCustomThemes] = useState([]);
  const [hiddenPresets, setHiddenPresets] = useState([]);
  const [presetOverrides, setPresetOverrides] = useState({});
  const [editingThemeTarget, setEditingThemeTarget] = useState(null);
  const [showThemeBuilder, setShowThemeBuilder] = useState(false);
  const [themeDraft, setThemeDraft] = useState({
    name: '',
    bgColor: '#121212',
    cardColor: '#1d1d1d',
    accentColor: '#f59e0b'
  });
  const [platformCommissions, setPlatformCommissions] = useState({
    Swiggy: 22,
    Zomato: 22,
    MagicPin: 15,
    'Uber Eats': 20
  });
  const [savingDesign, setSavingDesign] = useState(false);
  const [sortOption, setSortOption] = useState('Default');
  const [showComboBuilder, setShowComboBuilder] = useState(false);
  // comboSelections: { [menuItemId]: { selected: bool, variantIds: Set<number> } }
  const [comboSelections, setComboSelections] = useState({});
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [filterType, setFilterType] = useState('All');
  const [filterCostStatus, setFilterCostStatus] = useState(() =>
    searchParams.get('filter') === 'missing_cost' ? 'missing' : 'all'
  );
  
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    price: '',
    has_sizes_pricing: false,
    swiggy_price: '',
    zomato_price: '',
    cost_price: '',
    category: '',
    image_url: '',
    is_veg: 1,
    is_spicy: 0,
    is_available: 1,
    tags: []
  });
  const [tagInput, setTagInput] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef(null);
  const excelInputRef = useRef(null);

  const fetchMenu = useCallback(async () => {
    try {
      const [res, catRes] = await Promise.all([
        api.get('/menu'),
        api.get('/menu/categories')
      ]);
      const nextPureVeg = res.data?.pureVeg !== undefined ? Boolean(res.data.pureVeg) : pureVeg;
      if (res.data?.pureVeg !== undefined) {
        setPureVeg(Boolean(res.data.pureVeg));
      }
      setMenu(res.data.data || []);
      const cats = catRes.data.data || [];
      setCategories(cats);
      setFilterCategory(prev => (prev && !cats.includes(prev) ? '' : prev));
      if (nextPureVeg) {
        setFilterType('All');
        setSortOption(prev => (prev.startsWith('Type') ? 'Default' : prev));
      }
    } catch (err) {
      console.error(err);
    }
  }, [pureVeg]);

  useEffect(() => {
    if (outletContext.pureVeg !== undefined) {
      setPureVeg(Boolean(outletContext.pureVeg));
    }
    if (outletContext.dietaryMode) {
      setDietaryMode(outletContext.dietaryMode);
    }
  }, [outletContext.pureVeg, outletContext.dietaryMode]);

  const fetchDesignSettings = useCallback(async () => {
    try {
      const res = await api.get('/settings');
      const data = res.data?.data;
      if (data) {
        if (data.menuShowPhotos !== undefined) setMenuShowPhotos(Boolean(data.menuShowPhotos));
        if (data.menuTheme) setMenuTheme(data.menuTheme);
        if (Array.isArray(data.customThemes)) setCustomThemes(data.customThemes);
        if (Array.isArray(data.hiddenPresets)) setHiddenPresets(data.hiddenPresets);
        if (data.presetOverrides && typeof data.presetOverrides === 'object') setPresetOverrides(data.presetOverrides);
        if (data.dietaryMode) setDietaryMode(data.dietaryMode);
        if (data.platformCommissions && typeof data.platformCommissions === 'object') {
          setPlatformCommissions((prev) => ({ ...prev, ...data.platformCommissions }));
        }
      }
    } catch (err) {
      console.error('Error loading menu design settings:', err);
    }
  }, []);

  useEffect(() => {
    fetchMenu();
  }, [pureVeg]);

  useEffect(() => {
    fetchDesignSettings();
  }, [fetchDesignSettings]);

  useEffect(() => {
    const handleResetEvent = () => {
      fetchMenu();
    };
    window.addEventListener('storeDataReset', handleResetEvent);
    return () => window.removeEventListener('storeDataReset', handleResetEvent);
  }, [fetchMenu]);

  useEffect(() => {
    const handleConfigUpdate = (e) => {
      if (e?.detail?.dietaryMode) {
        setDietaryMode(e.detail.dietaryMode);
      }
      if (e?.detail?.pureVeg !== undefined) {
        const nextVal = Boolean(e.detail.pureVeg);
        setPureVeg(nextVal);
        if (!e?.detail?.dietaryMode) {
          setDietaryMode(nextVal ? 'pure_veg' : 'all');
        }
        if (nextVal) {
          setFilterType('All');
          setSortOption(prev => (prev.startsWith('Type') ? 'Default' : prev));
          setFormData(prev => ({ ...prev, is_veg: 1 }));
          setEditingItem(prev => {
            if (prev && prev.is_veg === 0) {
              setIsModalOpen(false);
              return null;
            }
            return prev;
          });
        }
      }
    };
    window.addEventListener('restaurantConfigUpdated', handleConfigUpdate);
    return () => window.removeEventListener('restaurantConfigUpdated', handleConfigUpdate);
  }, []);

  const toggleAvailability = async (id, currentStatus) => {
    try {
      await api.patch(`/menu/${id}/availability`, { is_available: currentStatus ? 0 : 1 });
      fetchMenu();
    } catch (err) {
      alert('Error updating availability');
    }
  };

  const handleAddTag = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      const newTag = tagInput.trim().replace(',', '');
      if (newTag && !formData.tags.includes(newTag)) {
        setFormData(prev => ({ ...prev, tags: [...prev.tags, newTag] }));
      }
      setTagInput('');
    }
  };

  const removeTag = (tagToRemove) => {
    setFormData(prev => ({ ...prev, tags: prev.tags.filter(t => t !== tagToRemove) }));
  };

  // Build description + cost from comboSelections
  const buildComboState = (selections, menuList) => {
    const lines = [];
    let totalCost = 0;
    for (const [itemId, sel] of Object.entries(selections)) {
      if (!sel.selected) continue;
      const mi = menuList.find(m => m.id === parseInt(itemId));
      if (!mi) continue;
      totalCost += parseFloat(mi.cost_price) || 0;
      const selectedVariants = mi.variants?.filter(v => sel.variantIds.has(v.id)) || [];
      if (selectedVariants.length === 0) {
        lines.push(`- 1x ${mi.name}`);
      } else {
        const varNames = selectedVariants.map(v => v.name).join(' & ');
        totalCost += selectedVariants.reduce((s, v) => s + (parseFloat(v.cost_price) || 0), 0);
        lines.push(`- 1x ${mi.name} (${varNames})`);
      }
    }
    return { description: lines.join('\n'), cost_price: totalCost };
  };

  // Parse an existing description into comboSelections
  const parseDescriptionToSelections = (description, menuList) => {
    const selections = {};
    const lines = (description || '').split('\n').map(l => l.trim()).filter(l => l.startsWith('- '));
    for (const line of lines) {
      // Match: - 1x ItemName (Addon1 & Addon2) or - 1x ItemName
      const match = line.match(/^- 1x (.+?)(?:\s*\((.+)\))?$/);
      if (!match) continue;
      const [, itemName, variantStr] = match;
      const mi = menuList.find(m => m.name === itemName);
      if (!mi) continue;
      const variantNames = variantStr ? variantStr.split(' & ').map(s => s.trim()) : [];
      const variantIds = new Set(
        (mi.variants || []).filter(v => variantNames.includes(v.name)).map(v => v.id)
      );
      selections[mi.id] = { selected: true, variantIds };
    }
    return selections;
  };

  const handleOpenModal = (item = null, isCombo = false) => {
    const isEditingCombo = item && item.category === 'Combo Meals';
    const willShowCombo = isCombo || isEditingCombo;
    setShowComboBuilder(willShowCombo);
    if (item) {
      setEditingItem(item);
      const itemSizes = getDishSizes(item);
      const parsed = {
        name: item.name,
        description: item.description || '',
        price: item.price,
        has_sizes_pricing: itemSizes.length > 0 && Number(item.price) <= 0,
        swiggy_price: item.swiggy_price ?? '',
        zomato_price: item.zomato_price ?? '',
        cost_price: item.cost_price || '',
        category: item.category,
        image_url: item.image_url || '',
        is_veg: pureVeg ? 1 : item.is_veg,
        is_spicy: item.is_spicy ? 1 : 0,
        is_available: item.is_available,
        tags: item.tags ? (typeof item.tags === 'string' ? JSON.parse(item.tags) : item.tags) : []
      };
      setFormData(parsed);
      setImagePreview(item.image_url || null);
      if (willShowCombo) {
        setComboSelections(parseDescriptionToSelections(item.description || '', menu));
      }
    } else {
      setEditingItem(null);
      setFormData({
        name: '', description: '', price: '', has_sizes_pricing: false, swiggy_price: '', zomato_price: '', cost_price: '', category: isCombo ? 'Combo Meals' : '', image_url: '', is_veg: 1, is_spicy: 0, is_available: 1, tags: []
      });
      setImagePreview(null);
      setComboSelections({});
    }
    setImageFile(null);
    setTagInput('');
    setIsModalOpen(true);
  };

  const handleImageSelect = (file) => {
    if (!file) return;
    setImageFile(file);
    const reader = new FileReader();
    reader.onloadend = () => {
      setImagePreview(reader.result);
      setFormData(prev => ({ ...prev, image_url: reader.result }));
    };
    reader.readAsDataURL(file);
  };

  const handleDragOver = useCallback((e) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback((e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith('image/')) {
      handleImageSelect(file);
    }
  }, []);

  const handleFileInputChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      handleImageSelect(file);
    }
  };

  const removeImage = () => {
    setImageFile(null);
    setImagePreview(null);
    setFormData(prev => ({ ...prev, image_url: '' }));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const { has_sizes_pricing, ...rest } = formData;
    const payload = {
      ...rest,
      price: has_sizes_pricing && (rest.price === '' || rest.price === null || rest.price === undefined) ? 0 : rest.price,
      is_veg: pureVeg ? 1 : formData.is_veg,
      is_spicy: formData.is_spicy ? 1 : 0,
      tags: JSON.stringify(formData.tags)
    };
    try {
      if (editingItem) {
        await api.put(`/menu/${editingItem.id}`, payload);
      } else {
        await api.post('/menu', payload);
      }
      setIsModalOpen(false);
      setImageFile(null);
      setImagePreview(null);
      fetchMenu();
      outletContext.refreshRestaurantSettings?.();
    } catch (err) {
      alert(err.response?.data?.message || 'Error saving menu item');
    }
  };

  const handleDelete = async (id) => {
    if (!confirm('Are you sure you want to delete this item?')) return;
    try {
      await api.delete(`/menu/${id}`);
      fetchMenu();
      outletContext.refreshRestaurantSettings?.();
    } catch (err) {
      alert('Error deleting item');
    }
  };

  const openVariantPanel = async (item) => {
    setVariantPanelItem(item);
    setVariantForm({
      name: '',
      variant_type: 'size',
      price: '',
      swiggy_price: '',
      zomato_price: '',
      cost_price: '',
      is_default: false,
      size_prices: {}
    });
    const res = await api.get(`/menu/${item.id}/variants`);
    setVariants(res.data.data || []);
  };

  const addVariant = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/menu/${variantPanelItem.id}/variants`, {
        ...variantForm,
        price: variantForm.price === '' ? (variantForm.variant_type === 'prep' ? 0 : '') : Number(variantForm.price),
        swiggy_price: variantForm.swiggy_price === '' ? null : Number(variantForm.swiggy_price),
        zomato_price: variantForm.zomato_price === '' ? null : Number(variantForm.zomato_price),
        cost_price: variantForm.cost_price === '' ? 0 : Number(variantForm.cost_price),
        is_default: variantForm.variant_type === 'prep' ? Boolean(variantForm.is_default) : false,
        size_prices: variantForm.variant_type === 'prep' ? (variantForm.size_prices || {}) : {}
      });
      const res = await api.get(`/menu/${variantPanelItem.id}/variants`);
      setVariants(res.data.data || []);
      setVariantForm((prev) => ({
        ...prev,
        name: '',
        price: '',
        swiggy_price: '',
        zomato_price: '',
        cost_price: '',
        is_default: false,
        size_prices: {}
      }));
      fetchMenu();
    } catch (err) {
      alert(err.response?.data?.message || 'Error adding variant');
    }
  };

  const setDefaultPrepVariant = async (variantId) => {
    if (!variantPanelItem) return;
    try {
      await api.put(`/menu/${variantPanelItem.id}/variants/${variantId}`, { is_default: true });
      const res = await api.get(`/menu/${variantPanelItem.id}/variants`);
      setVariants(res.data.data || []);
      fetchMenu();
    } catch (err) {
      alert('Failed to update default preparation preference');
    }
  };

  const deleteVariant = async (variantId) => {
    try {
      await api.delete(`/menu/${variantPanelItem.id}/variants/${variantId}`);
      setVariants(prev => prev.filter(v => v.id !== variantId));
      fetchMenu();
    } catch (err) {
      alert('Error deleting variant');
    }
  };

  const persistThemePayload = async (nextState = {}) => {
    const payload = {
      menuShowPhotos,
      menuTheme,
      customThemes,
      hiddenPresets,
      presetOverrides,
      platformCommissions,
      ...nextState
    };
    const res = await api.put('/settings', payload);
    const saved = res.data?.data;
    if (saved) {
      if (saved.menuTheme) setMenuTheme(saved.menuTheme);
      if (Array.isArray(saved.customThemes)) setCustomThemes(saved.customThemes);
      if (Array.isArray(saved.hiddenPresets)) setHiddenPresets(saved.hiddenPresets);
      if (saved.presetOverrides) setPresetOverrides(saved.presetOverrides);
    }
  };

  const saveDesignSettings = async () => {
    setSavingDesign(true);
    try {
      await persistThemePayload();
      setIsDesignModalOpen(false);
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to save menu design settings');
    } finally {
      setSavingDesign(false);
    }
  };

  const openThemeBuilderForNew = () => {
    if (customThemes.length >= 2) {
      return alert('You can save up to 2 custom themes. Edit or delete one of your saved custom themes first.');
    }
    setEditingThemeTarget(null);
    setThemeDraft({
      name: `Custom Theme ${customThemes.length + 1}`,
      bgColor: '#160d18',
      cardColor: '#231628',
      accentColor: '#ec4899'
    });
    setShowThemeBuilder(true);
  };

  const openThemeBuilderForEdit = (themeObj) => {
    if (!themeObj || themeObj.id === 'midnight_gold') return;
    setEditingThemeTarget(themeObj.id);
    setThemeDraft({
      name: themeObj.name || '',
      bgColor: themeObj.bgColor || themeObj.swatches?.[0] || '#ffffff',
      cardColor: themeObj.cardColor || themeObj.swatches?.[1] || '#ffffff',
      accentColor: themeObj.accentColor || themeObj.swatches?.[2] || '#f59e0b'
    });
    setShowThemeBuilder(true);
  };

  const saveThemeFromBuilder = async () => {
    const cleanName = String(themeDraft.name || '').trim() || 'Custom Theme';
    const cleanColors = {
      name: cleanName,
      bgColor: normalizeHex(themeDraft.bgColor, '#0d0d0d'),
      cardColor: normalizeHex(themeDraft.cardColor, '#181818'),
      accentColor: normalizeHex(themeDraft.accentColor, '#f59e0b')
    };

    try {
      setSavingDesign(true);
      if (editingThemeTarget === 'ivory_bistro' || editingThemeTarget === 'botanical_fresh') {
        const nextOverrides = { ...presetOverrides, [editingThemeTarget]: cleanColors };
        setPresetOverrides(nextOverrides);
        setMenuTheme(editingThemeTarget);
        setShowThemeBuilder(false);
        await persistThemePayload({ presetOverrides: nextOverrides, menuTheme: editingThemeTarget });
      } else if (editingThemeTarget) {
        const nextCustom = customThemes.map(t => (t.id === editingThemeTarget ? { ...t, ...cleanColors } : t));
        setCustomThemes(nextCustom);
        setMenuTheme(editingThemeTarget);
        setShowThemeBuilder(false);
        await persistThemePayload({ customThemes: nextCustom, menuTheme: editingThemeTarget });
      } else {
        if (customThemes.length >= 2) {
          return alert('Maximum 2 custom themes can be saved.');
        }
        const usedIds = new Set(customThemes.map(t => t.id));
        const newId = !usedIds.has('custom_1') ? 'custom_1' : 'custom_2';
        const nextCustom = [...customThemes, { id: newId, ...cleanColors }];
        setCustomThemes(nextCustom);
        setMenuTheme(newId);
        setShowThemeBuilder(false);
        await persistThemePayload({ customThemes: nextCustom, menuTheme: newId });
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to save custom theme');
    } finally {
      setSavingDesign(false);
    }
  };

  const deleteOrHideTheme = async (themeId) => {
    if (themeId === 'midnight_gold') return;
    try {
      setSavingDesign(true);
      if (themeId === 'ivory_bistro' || themeId === 'botanical_fresh') {
        const nextHidden = [...new Set([...hiddenPresets, themeId])];
        const nextOverrides = { ...presetOverrides };
        delete nextOverrides[themeId];
        const nextActive = menuTheme === themeId ? 'midnight_gold' : menuTheme;
        setHiddenPresets(nextHidden);
        setPresetOverrides(nextOverrides);
        setMenuTheme(nextActive);
        await persistThemePayload({ hiddenPresets: nextHidden, presetOverrides: nextOverrides, menuTheme: nextActive });
      } else {
        const nextCustom = customThemes.filter(t => t.id !== themeId);
        const nextActive = menuTheme === themeId ? 'midnight_gold' : menuTheme;
        setCustomThemes(nextCustom);
        setMenuTheme(nextActive);
        await persistThemePayload({ customThemes: nextCustom, menuTheme: nextActive });
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to remove theme');
    } finally {
      setSavingDesign(false);
    }
  };

  const restoreBuiltInPresets = async () => {
    try {
      setSavingDesign(true);
      setHiddenPresets([]);
      setPresetOverrides({});
      await persistThemePayload({ hiddenPresets: [], presetOverrides: {} });
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to restore presets');
    } finally {
      setSavingDesign(false);
    }
  };

  const pendingCostCount = menu.filter(item => (!pureVeg || item.is_veg !== 0) && (!item.cost_price || Number(item.cost_price) <= 0)).length;

  const filteredMenu = menu.filter(item => {
    if (pureVeg && item.is_veg === 0) return false;
    const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = filterCategory === '' || item.category === filterCategory;
    const matchesType = pureVeg || filterType === 'All'
                        ? true 
                        : filterType === 'Veg' ? item.is_veg === 1 : item.is_veg === 0;
    const hasValidCost = Number(item.cost_price) > 0;
    const matchesCost = filterCostStatus === 'all'
      ? true
      : filterCostStatus === 'missing' ? !hasValidCost : hasValidCost;
    return matchesSearch && matchesCategory && matchesType && matchesCost;
  });

  const sortedMenu = [...filteredMenu].sort((a, b) => {
    if (sortOption === 'Price (Low to High)') return a.price - b.price;
    if (sortOption === 'Price (High to Low)') return b.price - a.price;
    if (sortOption === 'Category (A-Z)') return a.category.localeCompare(b.category);
    if (sortOption === 'Name (A-Z)') return a.name.localeCompare(b.name);
    if (sortOption === 'Type (Veg First)') return b.is_veg - a.is_veg;
    if (sortOption === 'Type (Non-Veg First)') return a.is_veg - b.is_veg;
    return 0;
  });

  const handleDragStartCat = (e, index) => {
    setDraggedCatIndex(index);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOverCat = (e, index) => {
    e.preventDefault(); 
  };

  const handleDropCat = (e, targetIndex) => {
    e.preventDefault();
    if (draggedCatIndex === null || draggedCatIndex === targetIndex) return;
    const newCats = [...categories];
    const [removed] = newCats.splice(draggedCatIndex, 1);
    newCats.splice(targetIndex, 0, removed);
    setCategories(newCats);
    setDraggedCatIndex(null);
  };

  const saveCategoryOrder = async () => {
    try {
      await api.post('/menu/categories/order', { categories });
      setIsCategoryModalOpen(false);
      fetchMenu();
    } catch (err) {
      alert('Error saving category order');
    }
  };

  const buildWorkbookGuideSheet = () => {
    return XLSX.utils.aoa_to_sheet([
      ['Column', 'Required', 'Format / Example & Notes'],
      ['Name', 'Yes', 'Dish name. Re-importing an existing dish name updates its prices, details, sizes & add-ons.'],
      ['Category', 'Yes', 'e.g. Pizza, Starters, Beverages'],
      ['StorePrice', 'Yes', 'Dine-in / Takeaway selling price in Rs (e.g. 199). Legacy "Price" column is also supported.'],
      ['SwiggyPrice', 'No', 'Optional Swiggy menu price (e.g. 249). Leave blank to auto-use StorePrice.'],
      ['ZomatoPrice', 'No', 'Optional Zomato menu price (e.g. 249). Leave blank to auto-use StorePrice.'],
      ['CostPrice', 'No', 'Dish cost price for profit reports (e.g. 85). Optional.'],
      ...(pureVeg ? [] : [['IsVeg', 'No', 'Veg or Non-Veg (also accepts Yes/No or 1/0). Defaults to Veg.']]),
      ['Spicy', 'No', 'Yes or No (also accepts 1/0 or true/false). Shows a red chili mark on spicy dishes. Defaults to No.'],
      ['Available', 'No', 'Yes or No (also accepts 1/0). Defaults to Yes.'],
      ['Description', 'No', 'Short menu description shown under the dish name.'],
      ['Tags', 'No', 'Comma-separated highlights, e.g. Bestseller, Cheesy'],
      ['Sizes', 'No', 'Pipe-separated sizes: Name:StorePrice[:SwiggyPrice[:ZomatoPrice[:CostPrice]]]. Example: 8 inch:199:249:249:80 | 10 inch:299:369:369:120'],
      ['PrepPreferences', 'No', 'Pipe-separated prep choices: Name[:ExtraPrice[:Swiggy[:Zomato[:Cost[:Default]]]]]. Leave price blank/0 for free. Example: Hand Tossed:0::::Default | Thin Crust:0 | Cheese Burst:80:95:95:25'],
      ['AddOns', 'No', 'Pipe-separated extras: Name:StorePrice[:SwiggyPrice[:ZomatoPrice[:CostPrice]]]. Example: Extra Cheese:60:75:75:20 | Olives:40']
    ]);
  };

  const buildMenuWorksheet = (rows) => {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [
      { wch: 24 },
      { wch: 16 },
      { wch: 12 },
      { wch: 13 },
      { wch: 13 },
      { wch: 11 },
      ...(pureVeg ? [] : [{ wch: 10 }]),
      { wch: 9 },
      { wch: 10 },
      { wch: 30 },
      { wch: 22 },
      { wch: 44 },
      { wch: 44 },
      { wch: 38 }
    ];
    return ws;
  };

  const downloadSampleDemo = () => {
    const headers = pureVeg
      ? ['Name', 'Category', 'StorePrice', 'SwiggyPrice', 'ZomatoPrice', 'CostPrice', 'Spicy', 'Available', 'Description', 'Tags', 'Sizes', 'PrepPreferences', 'AddOns']
      : ['Name', 'Category', 'StorePrice', 'SwiggyPrice', 'ZomatoPrice', 'CostPrice', 'IsVeg', 'Spicy', 'Available', 'Description', 'Tags', 'Sizes', 'PrepPreferences', 'AddOns'];

    const row = (vegVal, colsAfterVeg) => (pureVeg ? colsAfterVeg : [vegVal, ...colsAfterVeg]);

    const demoRows = [
      row('Veg', ['Margherita Pizza', 'Pizza', 0, '', '', '', 'No', 'Yes', 'Classic mozzarella & San Marzano tomato sauce (price comes from selected size)', 'Bestseller', '8 inch:249:299:299:85 | 10 inch:399:469:469:130 | 14 inch:549:629:629:185', 'Thin Crust:0::::Default | Hand Tossed:0 | Cheese Burst:80:95:95:25', 'Extra Cheese:60:75:75:20 | Black Olives:40:50:50:10']),
      row('Veg', ['Peri Peri Paneer Pizza', 'Pizza', 0, '', '', '', 'Yes', 'Yes', 'Spiced peri-peri cottage cheese, peppers & onion', 'Jain, Half Jain', '8 inch:329:379:379:110 | 10 inch:479:549:549:165', 'Thin Crust:0::::Default | Cheese Burst:90:105:105:30', 'Extra Paneer:70:85:85:25']),
      row('Veg', ['Tandoori Roti', 'Breads', 35, 45, 45, 10, 'No', 'Yes', 'Fresh clay-oven flatbread — choose flour base', '', '', 'Maida Roti:0::::Default | Whole Wheat Roti:15:::5', 'Butter Brush:10:::3']),
      row('Veg', ['Paneer Butter Masala', 'Main Course', 290, 349, 349, 115, 'No', 'Yes', 'Rich tomato cashew gravy with soft paneer cubes', 'Jain, Half Jain, Less Oil', '', '', 'Extra Gravy:50:60:60:15']),
      row(pureVeg ? 'Veg' : 'Non-Veg', [pureVeg ? 'Hot Schezwan Fries' : 'Crispy Chicken Wings', 'Starters', pureVeg ? 140 : 240, pureVeg ? 179 : 289, pureVeg ? 179 : 289, pureVeg ? 45 : 95, 'Yes', 'Yes', pureVeg ? 'Golden fries tossed in fiery Schezwan glaze' : 'Double-fried wings glazed in spicy peri-peri sauce', 'Spicy Special', '', '', 'Cheese Dip:40:50:50:12 | Jalapeno Dip:35:45:45:10'])
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, buildMenuWorksheet([headers, ...demoRows]), 'Menu');
    XLSX.utils.book_append_sheet(wb, buildWorkbookGuideSheet(), 'Guide');
    XLSX.writeFile(wb, 'Menu_Sample_Demo.xlsx');
  };

  const downloadFormat = () => {
    const headers = pureVeg
      ? ['Name', 'Category', 'StorePrice', 'SwiggyPrice', 'ZomatoPrice', 'CostPrice', 'Spicy', 'Available', 'Description', 'Tags', 'Sizes', 'PrepPreferences', 'AddOns']
      : ['Name', 'Category', 'StorePrice', 'SwiggyPrice', 'ZomatoPrice', 'CostPrice', 'IsVeg', 'Spicy', 'Available', 'Description', 'Tags', 'Sizes', 'PrepPreferences', 'AddOns'];

    const sampleRow1 = pureVeg
      ? ['Margherita Pizza', 'Pizza', 199, 249, 249, 85, 'No', 'Yes', 'Classic cheese margherita pizza', 'Bestseller, Cheesy', '8 inch:199:249:249:80 | 10 inch:299:369:369:120 | 14 inch:449:529:529:180', 'Hand Tossed:0::::Default | Thin Crust:0 | Cheese Burst:80:95:95:25', 'Extra Cheese:60:75:75:20 | Jalapenos:40:50:50:10']
      : ['Margherita Pizza', 'Pizza', 199, 249, 249, 85, 'Veg', 'No', 'Yes', 'Classic cheese margherita pizza', 'Bestseller, Cheesy', '8 inch:199:249:249:80 | 10 inch:299:369:369:120 | 14 inch:449:529:529:180', 'Hand Tossed:0::::Default | Thin Crust:0 | Cheese Burst:80:95:95:25', 'Extra Cheese:60:75:75:20 | Jalapenos:40:50:50:10'];

    const sampleRow2 = pureVeg
      ? ['Masala Fries', 'Starters', 120, 149, 149, 45, 'Yes', 'Yes', 'Crispy spiced French fries', 'Crispy', '', '', 'Peri Peri Dip:30']
      : ['Masala Fries', 'Starters', 120, 149, 149, 45, 'Veg', 'Yes', 'Yes', 'Crispy spiced French fries', 'Crispy', '', '', 'Peri Peri Dip:30'];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, buildMenuWorksheet([headers, sampleRow1, sampleRow2]), 'Menu');
    XLSX.utils.book_append_sheet(wb, buildWorkbookGuideSheet(), 'Guide');
    XLSX.writeFile(wb, 'Menu_Import_Template.xlsx');
  };

  const exportMenuExcel = () => {
    const visibleItems = menu.filter(item => !pureVeg || item.is_veg !== 0);
    if (visibleItems.length === 0) {
      return alert('No menu items available to export.');
    }

    const headers = pureVeg
      ? ['Name', 'Category', 'StorePrice', 'SwiggyPrice', 'ZomatoPrice', 'CostPrice', 'Spicy', 'Available', 'Description', 'Tags', 'Sizes', 'PrepPreferences', 'AddOns']
      : ['Name', 'Category', 'StorePrice', 'SwiggyPrice', 'ZomatoPrice', 'CostPrice', 'IsVeg', 'Spicy', 'Available', 'Description', 'Tags', 'Sizes', 'PrepPreferences', 'AddOns'];

    const rows = visibleItems.map(item => {
      let tagsArr = [];
      try {
        tagsArr = item.tags ? (typeof item.tags === 'string' ? JSON.parse(item.tags) : item.tags) : [];
      } catch {
        tagsArr = [];
      }
      const sizesStr = serializeVariantsForSheet(getDishSizes(item));
      const prepsStr = serializeVariantsForSheet(getDishPreps(item));
      const addonsStr = serializeVariantsForSheet(getDishAddons(item));
      const baseCols = [
        item.name,
        item.category,
        Number(item.price) || 0,
        item.swiggy_price !== null && item.swiggy_price !== undefined ? Number(item.swiggy_price) : '',
        item.zomato_price !== null && item.zomato_price !== undefined ? Number(item.zomato_price) : '',
        Number(item.cost_price) > 0 ? Number(item.cost_price) : '',
      ];
      const vegCol = pureVeg ? [] : [item.is_veg === 0 ? 'Non-Veg' : 'Veg'];
      const tailCols = [
        item.is_spicy ? 'Yes' : 'No',
        item.is_available ? 'Yes' : 'No',
        item.description || '',
        Array.isArray(tagsArr) ? tagsArr.join(', ') : '',
        sizesStr,
        prepsStr,
        addonsStr
      ];
      return [...baseCols, ...vegCol, ...tailCols];
    });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, buildMenuWorksheet([headers, ...rows]), 'Menu');
    XLSX.utils.book_append_sheet(wb, buildWorkbookGuideSheet(), 'Guide');
    const dateStamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `Menu_Export_${dateStamp}.xlsx`);
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const bstr = evt.target.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const data = XLSX.utils.sheet_to_json(ws, { defval: '' });

        if (data.length === 0) {
          return alert('File is empty');
        }

        const actualKeys = Object.keys(data[0]).map(k => k.trim());
        const hasName = actualKeys.includes('Name');
        const hasCategory = actualKeys.includes('Category');
        const hasPrice = actualKeys.includes('StorePrice') || actualKeys.includes('Price');

        if (!hasName || !hasCategory || !hasPrice) {
          return alert(
            'Invalid format! Required columns missing: Name, Category, StorePrice (or Price).\nPlease download the updated Format template or Export your menu first.'
          );
        }

        const hasSwiggyCol = actualKeys.includes('SwiggyPrice');
        const hasZomatoCol = actualKeys.includes('ZomatoPrice');

        const itemsToImport = data.map(rawRow => {
          const row = {};
          for (const [k, v] of Object.entries(rawRow)) {
            row[k.trim()] = v;
          }

          const sizeList = parseVariantsFromSheet(String(row.Sizes || ''), 'size', false);
          const prepList = parseVariantsFromSheet(String(row.PrepPreferences || ''), 'prep', false);
          const addonList = parseVariantsFromSheet(String(row.AddOns || ''), 'addon', false);
          const legacyVariants = parseVariantsFromSheet(String(row.Variants || ''), 'addon', true);

          const payloadItem = {
            name: String(row.Name || '').trim(),
            description: row.Description !== undefined ? String(row.Description) : '',
            price: row.StorePrice !== undefined && row.StorePrice !== '' ? row.StorePrice : row.Price,
            cost_price: row.CostPrice,
            category: String(row.Category || '').trim(),
            is_veg: pureVeg && (row.IsVeg === undefined || row.IsVeg === '') ? 1 : row.IsVeg,
            tags: row.Tags ? JSON.stringify(row.Tags.toString().split(',').map(t => t.trim()).filter(Boolean)) : '[]',
            variants: [...sizeList, ...prepList, ...addonList, ...legacyVariants]
          };

          if (hasSwiggyCol) {
            payloadItem.swiggy_price = row.SwiggyPrice === '' ? null : row.SwiggyPrice;
          }
          if (hasZomatoCol) {
            payloadItem.zomato_price = row.ZomatoPrice === '' ? null : row.ZomatoPrice;
          }
          if (actualKeys.includes('Available')) {
            payloadItem.is_available = row.Available;
          }
          if (actualKeys.includes('Spicy')) {
            payloadItem.is_spicy = row.Spicy;
          } else if (actualKeys.includes('IsSpicy')) {
            payloadItem.is_spicy = row.IsSpicy;
          }

          return payloadItem;
        });

        const res = await api.post('/menu/bulk', { items: itemsToImport });
        const { imported = 0, updated = 0, skipped = 0, errors = [] } = res.data.data || {};
        
        if (errors.length > 0) {
          alert(`Import completed with some errors.\nNew Imported: ${imported}\nUpdated Existing: ${updated}\nSkipped: ${skipped}\n\nErrors:\n${errors.join('\n')}`);
        } else {
          alert(`Menu synced cleanly!\nNew Imported: ${imported}\nUpdated Existing: ${updated}`);
        }
        
        fetchMenu();
        outletContext.refreshRestaurantSettings?.();
      } catch (err) {
        console.error(err);
        alert('Failed to parse Excel/CSV file');
      }
    };
    reader.readAsBinaryString(file);
    e.target.value = null;
  };

  const inputCls = "w-full bg-white/5 border border-white/10 rounded-xl p-3 text-sm text-gray-200 focus:outline-none focus:ring-1 focus:ring-amber-500/50 focus:border-amber-500/50 transition-all placeholder:text-gray-600";
  const labelCls = "block text-xs text-gray-500 uppercase tracking-widest font-bold mb-2";
  const selectCls = "bg-[#0f0f0f] border border-white/10 text-gray-300 text-sm rounded-xl px-3 py-2.5 outline-none focus:ring-1 focus:ring-amber-500/50 transition-all";

  return (
    <div className="p-4 sm:p-6 lg:p-8 min-h-screen bg-[#0a0a0a] text-gray-200">
      {/* Header */}
      <div className="flex justify-between items-center mb-6 sm:mb-8 flex-wrap gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-serif font-black bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-600 bg-clip-text text-transparent tracking-tight">
              Menu
            </h1>
            {pureVeg && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold">
                <Leaf size={12} className="text-emerald-400" />
                {dietaryMode === 'veg_jain' ? 'Veg & Jain Restaurant' : 'Pure Veg Restaurant'}
              </span>
            )}
          </div>
          <p className="text-gray-500 text-sm mt-1 uppercase tracking-widest">
            {menu.length} items
            {maxMenuLimit !== null && (
              <span className={`ml-2 font-bold ${(usedMenuCount ?? menu.length) >= maxMenuLimit ? 'text-red-400' : 'text-violet-300'}`}>
                · Limit: {usedMenuCount ?? menu.length}/{maxMenuLimit}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <select value={sortOption} onChange={e => setSortOption(e.target.value)} className={selectCls}>
            <option>Default</option>
            <option>Name (A-Z)</option>
            <option>Category (A-Z)</option>
            <option>Price (Low to High)</option>
            <option>Price (High to Low)</option>
            {!pureVeg && <option>Type (Veg First)</option>}
            {!pureVeg && <option>Type (Non-Veg First)</option>}
          </select>
          <button onClick={downloadFormat} className="flex items-center gap-2 bg-white/5 border border-white/10 text-gray-400 hover:text-gray-200 hover:bg-white/10 px-4 py-2.5 rounded-xl font-medium text-sm transition-all cursor-pointer" title="Download blank Excel import template">
            <Download size={15} /> Format
          </button>
          <button onClick={downloadSampleDemo} className="flex items-center gap-2 bg-amber-500/10 border border-amber-500/25 text-amber-300 hover:bg-amber-500/20 px-4 py-2.5 rounded-xl font-medium text-sm transition-all cursor-pointer" title="Download a 5-dish demo Excel file showing how to fill Sizes, Prep Preferences, Spicy & Tags">
            <FileSpreadsheet size={15} /> Sample Excel
          </button>
          <button onClick={exportMenuExcel} className="flex items-center gap-2 bg-sky-500/10 border border-sky-500/20 text-sky-300 hover:bg-sky-500/20 px-4 py-2.5 rounded-xl font-medium text-sm transition-all cursor-pointer" title="Export current menu with Swiggy/Zomato prices, Sizes, Prep Preferences & Add-ons">
            <Download size={15} /> Export
          </button>
          <div>
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden" ref={excelInputRef} onChange={handleFileUpload} />
            <button onClick={() => excelInputRef.current?.click()} className="flex items-center gap-2 bg-green-500/10 border border-green-500/20 text-green-400 hover:bg-green-500/20 px-4 py-2.5 rounded-xl font-medium text-sm transition-all cursor-pointer" title="Import new items or update existing menu from Excel/CSV">
              <FileSpreadsheet size={15} /> Import
            </button>
          </div>
          <button onClick={() => setIsCategoryModalOpen(true)} className="bg-white/5 border border-white/10 text-gray-400 hover:text-gray-200 hover:bg-white/10 px-4 py-2.5 rounded-xl font-medium text-sm transition-all">
            Manage Categories
          </button>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('openStoreResetModal', { detail: { clearMenu: true, clearHistoryAndBilling: false } }))}
            className="flex items-center gap-1.5 bg-rose-500/10 border border-rose-500/25 text-rose-300 hover:bg-rose-500/20 px-3.5 py-2.5 rounded-xl font-bold text-sm transition-all cursor-pointer"
            title="Clear whole menu or start a fresh session"
          >
            <RotateCcw size={14} /> Reset
          </button>
          <button
            type="button"
            onClick={() => setIsDesignModalOpen(true)}
            className="flex items-center gap-2 bg-violet-500/10 border border-violet-500/25 text-violet-300 hover:bg-violet-500/20 px-4 py-2.5 rounded-xl font-bold text-sm transition-all"
          >
            <Palette size={15} />
            <span>Menu Design & Photos</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/40 border border-white/10 text-gray-300">
              {getMenuTheme(menuTheme, customThemes, presetOverrides).name} · {menuShowPhotos ? 'Photos On' : 'No Photos'}
            </span>
          </button>
          <button
            type="button"
            disabled={maxMenuLimit !== null && (usedMenuCount ?? menu.length) >= maxMenuLimit}
            onClick={() => handleOpenModal(null, true)}
            className="bg-amber-500/10 border border-amber-500/20 text-amber-400 hover:bg-amber-500/20 px-4 py-2.5 rounded-xl font-bold text-sm transition-all uppercase tracking-wider disabled:opacity-40 disabled:cursor-not-allowed">
            + Combo Meal
          </button>
          <button
            type="button"
            disabled={maxMenuLimit !== null && (usedMenuCount ?? menu.length) >= maxMenuLimit}
            onClick={() => handleOpenModal()}
            className="bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black px-5 py-2.5 rounded-xl shadow-[0_0_15px_rgba(245,158,11,0.2)] hover:shadow-[0_0_20px_rgba(245,158,11,0.35)] transition-all text-sm uppercase tracking-wider disabled:opacity-40 disabled:cursor-not-allowed">
            {maxMenuLimit !== null && (usedMenuCount ?? menu.length) >= maxMenuLimit ? `Limit (${usedMenuCount ?? menu.length}/${maxMenuLimit})` : '+ Add Item'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 mb-6 bg-[#0f0f0f] border border-white/5 p-4 rounded-2xl items-center">
        <input
          type="text"
          placeholder="Search by name…"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="flex-1 min-w-[200px] bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-amber-500/50 placeholder:text-gray-600 transition-all"
        />
        <select value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)} className={selectCls}>
          <option value="">All Categories</option>
          {categories.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        {!pureVeg && (
          <select value={filterType} onChange={(e) => setFilterType(e.target.value)} className={selectCls}>
            <option value="All">All Types</option>
            <option value="Veg">Veg Only</option>
            <option value="Non-Veg">Non-Veg Only</option>
          </select>
        )}
        <select
          value={filterCostStatus}
          onChange={(e) => {
            const val = e.target.value;
            setFilterCostStatus(val);
            if (val === 'missing') setSearchParams({ filter: 'missing_cost' }, { replace: true });
            else setSearchParams({}, { replace: true });
          }}
          className={selectCls}
        >
          <option value="all">All Cost Status</option>
          <option value="missing">Missing Cost Price ({pendingCostCount})</option>
          <option value="set">Cost Price Set</option>
        </select>
      </div>

      {pendingCostCount > 0 && (
        <div className="mb-6 bg-amber-500/10 border border-amber-500/25 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-200">
            <AlertTriangle size={16} className="text-amber-400 shrink-0" />
            <span>
              <strong>{pendingCostCount} item{pendingCostCount === 1 ? '' : 's'}</strong> {pendingCostCount === 1 ? 'has' : 'have'} no cost price yet. Cost price is optional, though analytics regarding cost price &amp; profit will not be fully accurate until cost prices are added.
            </span>
          </div>
          {filterCostStatus !== 'missing' ? (
            <button
              type="button"
              onClick={() => setFilterCostStatus('missing')}
              className="px-3 py-1.5 rounded-xl bg-amber-500 text-black font-black text-xs uppercase tracking-wider cursor-pointer shrink-0"
            >
              Show {pendingCostCount} Pending
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setFilterCostStatus('all')}
              className="px-3 py-1.5 rounded-xl bg-white/10 text-gray-200 font-bold text-xs cursor-pointer shrink-0"
            >
              Show All Items
            </button>
          )}
        </div>
      )}
      
      <div className="bg-[#0f0f0f] border border-white/5 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-left min-w-[740px]">
          <thead>
            <tr className="border-b border-white/5">
              <th className="px-5 py-4 text-xs text-gray-500 uppercase tracking-widest font-bold">Item Name</th>
              <th className="px-5 py-4 text-xs text-gray-500 uppercase tracking-widest font-bold">Category</th>
              <th className="px-5 py-4 text-xs text-gray-500 uppercase tracking-widest font-bold">Sell Price</th>
              <th className="px-5 py-4 text-xs text-gray-500 uppercase tracking-widest font-bold">Cost Price</th>
              {!pureVeg && <th className="px-5 py-4 text-xs text-gray-500 uppercase tracking-widest font-bold">Type</th>}
              <th className="px-5 py-4 text-xs text-gray-500 uppercase tracking-widest font-bold">Available</th>
              <th className="px-5 py-4 text-xs text-gray-500 uppercase tracking-widest font-bold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {sortedMenu.map(item => (
              <tr key={item.id} className="hover:bg-white/[0.02] transition-colors">
                <td className="px-5 py-4 font-bold text-gray-200">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span>{item.name}</span>
                    {Boolean(item.is_spicy) && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-red-500/15 border border-red-500/35 text-red-400" title="Spicy Dish">
                        🌶️ Spicy
                      </span>
                    )}
                  </div>
                  {((getDishSizes(item).length > 0) || (getDishPreps(item).length > 0) || (getDishAddons(item).length > 0)) && (
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      {getDishSizes(item).length > 0 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/10 border border-sky-500/20 text-sky-300 font-semibold">
                          {getDishSizes(item).length} size{getDishSizes(item).length !== 1 ? 's' : ''}
                        </span>
                      )}
                      {getDishPreps(item).length > 0 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 font-semibold">
                          {getDishPreps(item).length} prep
                        </span>
                      )}
                      {getDishAddons(item).length > 0 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/10 border border-purple-500/20 text-purple-300 font-semibold">
                          {getDishAddons(item).length} add-on{getDishAddons(item).length !== 1 ? 's' : ''}
                        </span>
                      )}
                    </div>
                  )}
                </td>
                <td className="px-5 py-4 text-sm text-gray-500">{item.category}</td>
                <td className="px-5 py-4">
                  {(() => {
                    const itemSizes = getDishSizes(item);
                    if (itemSizes.length > 0) {
                      const sPrices = itemSizes.map(s => Number(s.price) || 0).filter(n => n > 0);
                      const minP = sPrices.length > 0 ? Math.min(...sPrices) : 0;
                      const maxP = sPrices.length > 0 ? Math.max(...sPrices) : 0;
                      return (
                        <div>
                          <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-black bg-sky-500/15 border border-sky-500/30 text-sky-300">
                            {minP === maxP ? `₹${minP}` : `₹${minP} – ₹${maxP}`}
                          </span>
                          <div className="text-[10px] text-gray-500 mt-0.5 font-semibold">By Size ({itemSizes.length})</div>
                        </div>
                      );
                    }
                    return <div className="font-black text-amber-500">₹{item.price}</div>;
                  })()}
                  {(Number(item.swiggy_price) > 0 || Number(item.zomato_price) > 0) && (
                    <div className="flex flex-wrap gap-1.5 mt-1 text-[10px] font-bold">
                      {Number(item.swiggy_price) > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-orange-500/10 text-orange-300 border border-orange-500/20">Swiggy ₹{item.swiggy_price}</span>
                      )}
                      {Number(item.zomato_price) > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-300 border border-rose-500/20">Zomato ₹{item.zomato_price}</span>
                      )}
                    </div>
                  )}
                </td>
                <td className="px-5 py-4">
                  {Number(item.cost_price) > 0 ? (
                    <span className="font-mono text-sm font-bold text-emerald-400">₹{item.cost_price}</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleOpenModal(item)}
                      className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 cursor-pointer transition-colors"
                    >
                      Pending Cost +
                    </button>
                  )}
                </td>
                {!pureVeg && (
                  <td className="px-5 py-4">
                    <span className={`px-2.5 py-1 rounded-full text-xs font-bold border ${
                      item.is_veg
                        ? 'bg-green-500/10 text-green-400 border-green-500/20'
                        : 'bg-red-500/10 text-red-400 border-red-500/20'
                    }`}>
                      {item.is_veg ? 'Veg' : 'Non-Veg'}
                    </span>
                  </td>
                )}
                <td className="px-5 py-4">
                  <button
                    onClick={() => toggleAvailability(item.id, item.is_available)}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-all ${
                      item.is_available ? 'bg-amber-500 shadow-[0_0_8px_rgba(251,191,36,0.4)]' : 'bg-white/10'
                    }`}
                  >
                    <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform shadow-sm ${
                      item.is_available ? 'translate-x-6' : 'translate-x-1'
                    }`} />
                  </button>
                </td>
                <td className="px-5 py-4 text-right">
                  <div className="flex items-center justify-end gap-2">
                    <button onClick={() => openVariantPanel(item)} className="text-xs font-bold px-3 py-1.5 rounded-lg bg-purple-500/10 text-purple-400 border border-purple-500/20 hover:bg-purple-500/20 transition-all">Sizes & Add-ons</button>
                    <button onClick={() => handleOpenModal(item)} className="text-xs font-bold px-3 py-1.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20 hover:bg-amber-500/20 transition-all">Edit</button>
                    <button onClick={() => handleDelete(item.id)} className="text-xs font-bold px-3 py-1.5 rounded-lg bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/20 transition-all">Delete</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {/* Sizes & Add-ons Management Panel */}
      {variantPanelItem && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[#0f0f0f] border border-white/10 rounded-2xl shadow-[0_0_40px_rgba(0,0,0,0.8)] w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex justify-between items-start px-6 py-5 border-b border-white/10">
              <div>
                <h2 className="text-lg font-serif font-black text-gray-100">Variants &amp; Preferences: {variantPanelItem.name}</h2>
                <p className="text-xs text-amber-500/70 mt-1 uppercase tracking-widest">Store base price: ₹{variantPanelItem.price}</p>
              </div>
              <button onClick={() => setVariantPanelItem(null)} className="text-gray-600 hover:text-gray-300 bg-white/5 rounded-full p-1.5 transition-colors">
                <X size={15} />
              </button>
            </div>
            <div className="p-6 space-y-5 overflow-y-auto flex-1">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Ruler size={14} className="text-sky-400" />
                  <h3 className="text-xs font-black uppercase tracking-widest text-sky-300">Sizes (Customer picks 1 · Full Price)</h3>
                </div>
                {variants.filter(v => (v.variant_type || 'addon') === 'size').length === 0 ? (
                  <p className="text-gray-600 text-xs italic bg-white/[0.02] border border-white/5 rounded-xl px-3 py-2.5">
                    No sizes set (e.g. 8 inch, 10 inch, 14 inch). Add sizes below if portion/inch pricing applies.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {variants.filter(v => (v.variant_type || 'addon') === 'size').map(v => (
                      <div key={v.id} className="flex items-center justify-between bg-sky-500/5 border border-sky-500/20 rounded-xl px-4 py-2.5">
                        <div>
                          <span className="font-bold text-sm text-gray-200">{v.name}</span>
                          <div className="flex flex-wrap gap-2 mt-0.5 text-[10px] text-gray-400 font-semibold">
                            <span>Cost: ₹{v.cost_price || 0}</span>
                            {Number(v.swiggy_price) > 0 && <span className="text-orange-300">Swiggy ₹{v.swiggy_price}</span>}
                            {Number(v.zomato_price) > 0 && <span className="text-rose-300">Zomato ₹{v.zomato_price}</span>}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-black text-sky-300 text-sm">₹{v.price}</span>
                          <button onClick={() => deleteVariant(v.id)} className="text-red-400/70 hover:text-red-400 text-xs font-bold transition-colors">Remove</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="text-xs font-black uppercase tracking-widest text-emerald-300 mb-2">
                  Preparation Preferences (Crust / Roti Base · Pick 1)
                </h3>
                {variants.filter(v => (v.variant_type || 'addon') === 'prep').length === 0 ? (
                  <p className="text-gray-600 text-xs italic bg-white/[0.02] border border-white/5 rounded-xl px-3 py-2.5">
                    No preparation preferences set (e.g. Thin Crust, Cheese Burst, Maida Roti, Whole Wheat Roti).
                  </p>
                ) : (
                  <div className="space-y-2">
                    {variants.filter(v => (v.variant_type || 'addon') === 'prep').map(v => {
                      const isDef = Number(v.is_default) === 1;
                      const extraPrice = Number(v.price) || 0;
                      const extraCost = Number(v.cost_price) || 0;
                      const sizePriceMap = parseSizePricesMap(v);
                      const panelSizes = variants.filter(sz => (sz.variant_type || 'addon') === 'size');
                      return (
                        <div key={v.id} className={`flex items-center justify-between border rounded-xl px-4 py-2.5 ${isDef ? 'bg-emerald-500/10 border-emerald-500/35' : 'bg-white/5 border-white/10'}`}>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-gray-200">{v.name}</span>
                              {isDef && (
                                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                  Default
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-2 mt-0.5 text-[10px] text-gray-400 font-semibold">
                              {extraCost > 0 && <span>Cost: ₹{extraCost}</span>}
                              {Number(v.swiggy_price) > 0 && <span className="text-orange-300">Swiggy +₹{v.swiggy_price}</span>}
                              {Number(v.zomato_price) > 0 && <span className="text-rose-300">Zomato +₹{v.zomato_price}</span>}
                              {panelSizes.map(sz => (
                                sizePriceMap[String(sz.id)] !== undefined ? (
                                  <span key={sz.id} className="text-sky-300">{sz.name}: +₹{sizePriceMap[String(sz.id)]}</span>
                                ) : null
                              ))}
                              {extraPrice <= 0 && extraCost <= 0 && Object.keys(sizePriceMap).length === 0 && <span className="text-emerald-400/80">Free option</span>}
                            </div>
                          </div>
                          <div className="flex items-center gap-2.5">
                            {extraPrice > 0 ? (
                              <span className="font-black text-amber-400 text-sm">+₹{extraPrice}</span>
                            ) : (
                              <span className="text-xs font-bold text-emerald-400">Free</span>
                            )}
                            {!isDef && (
                              <button
                                type="button"
                                onClick={() => setDefaultPrepVariant(v.id)}
                                className="text-[11px] font-bold px-2 py-1 rounded-lg bg-emerald-500/10 text-emerald-300 border border-emerald-500/25 hover:bg-emerald-500/20 transition-colors cursor-pointer"
                              >
                                Set Default
                              </button>
                            )}
                            <button type="button" onClick={() => deleteVariant(v.id)} className="text-red-400/70 hover:text-red-400 text-xs font-bold transition-colors">Remove</button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <h3 className="text-xs font-black uppercase tracking-widest text-purple-300 mb-2">Add-ons (Optional Extras · +₹)</h3>
                {variants.filter(v => { const t = v.variant_type || 'addon'; return t !== 'size' && t !== 'prep'; }).length === 0 ? (
                  <p className="text-gray-600 text-xs italic bg-white/[0.02] border border-white/5 rounded-xl px-3 py-2.5">No add-ons yet (e.g. Extra Cheese, Olives).</p>
                ) : (
                  <div className="space-y-2">
                    {variants.filter(v => { const t = v.variant_type || 'addon'; return t !== 'size' && t !== 'prep'; }).map(v => (
                      <div key={v.id} className="flex items-center justify-between bg-white/5 border border-white/10 rounded-xl px-4 py-2.5">
                        <div>
                          <span className="font-bold text-sm text-gray-200">{v.name}</span>
                          <div className="flex flex-wrap gap-2 mt-0.5 text-[10px] text-gray-400 font-semibold">
                            <span>Cost: ₹{v.cost_price || 0}</span>
                            {Number(v.swiggy_price) > 0 && <span className="text-orange-300">Swiggy +₹{v.swiggy_price}</span>}
                            {Number(v.zomato_price) > 0 && <span className="text-rose-300">Zomato +₹{v.zomato_price}</span>}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-black text-amber-400 text-sm">{v.price >= 0 ? `+₹${v.price}` : `-₹${Math.abs(v.price)}`}</span>
                          <button onClick={() => deleteVariant(v.id)} className="text-red-400/70 hover:text-red-400 text-xs font-bold transition-colors">Remove</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <form onSubmit={addVariant} className="border-t border-white/10 p-4 space-y-2.5 bg-[#121212]">
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setVariantForm(prev => ({ ...prev, variant_type: 'size', is_default: false }))}
                  className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all ${variantForm.variant_type === 'size' ? 'bg-sky-500/20 border-sky-400 text-sky-300' : 'bg-white/5 border-white/10 text-gray-400 hover:text-gray-200'}`}
                >
                  Size (e.g. 8")
                </button>
                <button
                  type="button"
                  onClick={() => setVariantForm(prev => ({ ...prev, variant_type: 'prep' }))}
                  className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all ${variantForm.variant_type === 'prep' ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300' : 'bg-white/5 border-white/10 text-gray-400 hover:text-gray-200'}`}
                >
                  Prep (e.g. Crust/Base)
                </button>
                <button
                  type="button"
                  onClick={() => setVariantForm(prev => ({ ...prev, variant_type: 'addon', is_default: false }))}
                  className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all ${variantForm.variant_type === 'addon' ? 'bg-purple-500/20 border-purple-400 text-purple-300' : 'bg-white/5 border-white/10 text-gray-400 hover:text-gray-200'}`}
                >
                  Add-on (+₹)
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <input
                  required
                  type="text"
                  placeholder={variantForm.variant_type === 'size' ? 'Size name (8 inch)' : variantForm.variant_type === 'prep' ? 'Prep name (Thin Crust / Wheat Roti)' : 'Add-on name'}
                  value={variantForm.name}
                  onChange={e => setVariantForm({ ...variantForm, name: e.target.value })}
                  className="col-span-2 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-amber-500/50 placeholder:text-gray-600"
                />
                <input
                  required={variantForm.variant_type === 'size'}
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder={variantForm.variant_type === 'size' ? 'Store ₹' : variantForm.variant_type === 'prep' ? '+₹ (0 = Free)' : '+₹ Sell'}
                  value={variantForm.price}
                  onChange={e => setVariantForm({ ...variantForm, price: e.target.value })}
                  className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-amber-500/50 placeholder:text-gray-600"
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Swiggy ₹"
                  value={variantForm.swiggy_price}
                  onChange={e => setVariantForm({ ...variantForm, swiggy_price: e.target.value })}
                  className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-orange-200 outline-none focus:ring-1 focus:ring-orange-500/50 placeholder:text-gray-600"
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Zomato ₹"
                  value={variantForm.zomato_price}
                  onChange={e => setVariantForm({ ...variantForm, zomato_price: e.target.value })}
                  className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-rose-200 outline-none focus:ring-1 focus:ring-rose-500/50 placeholder:text-gray-600"
                />
              </div>
              {variantForm.variant_type === 'prep' && (
                <div className="space-y-2">
                  <label className="flex items-center gap-2.5 bg-emerald-500/5 border border-emerald-500/20 rounded-xl px-3 py-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(variantForm.is_default)}
                      onChange={e => setVariantForm({ ...variantForm, is_default: e.target.checked })}
                      className="accent-emerald-500 w-4 h-4"
                    />
                    <span className="text-xs font-bold text-emerald-300">Set as default preparation preference for this dish</span>
                  </label>
                  {variants.some(sz => (sz.variant_type || 'addon') === 'size') && (
                    <div className="bg-sky-500/5 border border-sky-500/20 rounded-xl p-2.5 space-y-1.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-sky-300">
                        Per-Size Extra Price (Optional — leave blank to use +₹ above)
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {variants.filter(sz => (sz.variant_type || 'addon') === 'size').map(sz => (
                          <div key={sz.id} className="flex items-center gap-1.5 bg-black/30 border border-white/10 rounded-lg px-2 py-1">
                            <span className="text-[11px] font-bold text-gray-300 truncate">{sz.name}</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="+₹"
                              value={variantForm.size_prices?.[sz.id] ?? ''}
                              onChange={e => setVariantForm(prev => ({
                                ...prev,
                                size_prices: { ...(prev.size_prices || {}), [sz.id]: e.target.value }
                              }))}
                              className="w-16 ml-auto bg-white/5 border border-white/10 rounded px-1.5 py-0.5 text-xs text-amber-300 outline-none"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Cost price ₹ (Optional)"
                  value={variantForm.cost_price}
                  onChange={e => setVariantForm({ ...variantForm, cost_price: e.target.value })}
                  className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-amber-500/50 placeholder:text-gray-600"
                />
                <button type="submit" className="bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black px-5 py-2 rounded-xl text-sm">
                  + Add {variantForm.variant_type === 'size' ? 'Size' : variantForm.variant_type === 'prep' ? 'Prep' : 'Add-on'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setIsModalOpen(false)}>
          <div className="bg-[#0f0f0f] border border-white/10 rounded-2xl shadow-[0_0_40px_rgba(0,0,0,0.8)] max-w-lg w-full max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="sticky top-0 bg-[#0f0f0f]/95 backdrop-blur-xl border-b border-white/10 px-6 py-5 flex justify-between items-center">
              <h2 className="text-xl font-serif font-black text-gray-100">{editingItem ? 'Edit Item' : showComboBuilder ? '+ Combo Meal' : '+ Add Item'}</h2>
              <button onClick={() => setIsModalOpen(false)} className="text-gray-600 hover:text-gray-300 bg-white/5 rounded-full p-1.5 transition-colors"><X size={15} /></button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div>
                <label className={labelCls}>Name</label>
                <input required type="text" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} className={inputCls} />
              </div>
              {!pureVeg && (
                <div className="flex gap-4 bg-white/5 border border-white/10 p-3 rounded-xl">
                  <span className="text-xs text-gray-500 uppercase tracking-wider mr-2 self-center">Type:</span>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="radio" name="is_veg" checked={formData.is_veg === 1} onChange={() => setFormData({...formData, is_veg: 1})} className="accent-amber-500" />
                    <span className="text-sm font-bold text-green-400">Veg</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="radio" name="is_veg" checked={formData.is_veg === 0} onChange={() => setFormData({...formData, is_veg: 0})} className="accent-amber-500" />
                    <span className="text-sm font-bold text-red-400">Non-Veg</span>
                  </label>
                </div>
              )}
              <div className="flex items-center justify-between bg-white/5 border border-white/10 p-3 rounded-xl">
                <div className="flex items-center gap-2.5">
                  <span className="text-base leading-none" aria-hidden="true">🌶️</span>
                  <div>
                    <p className="text-sm font-bold text-gray-100">Spicy Dish</p>
                    <p className="text-[11px] text-gray-400">Shows a red chili mark on menu &amp; POS</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFormData(prev => ({ ...prev, is_spicy: prev.is_spicy ? 0 : 1 }))}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-all cursor-pointer ${
                    formData.is_spicy ? 'bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.45)]' : 'bg-white/10'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform shadow-sm ${
                      formData.is_spicy ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
              <div className={`grid grid-cols-1 ${showComboBuilder ? 'sm:grid-cols-2' : 'sm:grid-cols-3'} gap-3`}>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <label className="text-xs text-gray-500 uppercase tracking-widest font-bold">Store Sell Price (₹)</label>
                    <label className="flex items-center gap-1 text-[10px] text-sky-300 font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(formData.has_sizes_pricing)}
                        onChange={e => setFormData(prev => ({
                          ...prev,
                          has_sizes_pricing: e.target.checked,
                          price: e.target.checked ? 0 : prev.price
                        }))}
                        className="accent-sky-400"
                      />
                      By Size
                    </label>
                  </div>
                  <input
                    required={!formData.has_sizes_pricing}
                    disabled={Boolean(formData.has_sizes_pricing)}
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.has_sizes_pricing ? 0 : formData.price}
                    onChange={e => setFormData({...formData, price: e.target.value})}
                    placeholder={formData.has_sizes_pricing ? 'Set via Variants & Preferences' : 'e.g. 199'}
                    className={`${inputCls} ${formData.has_sizes_pricing ? 'opacity-50 cursor-not-allowed' : ''}`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Cost Price (₹) <span className="text-[10px] text-gray-600 normal-case font-normal">(Optional)</span></label>
                  <input type="number" min="0" step="0.01" value={formData.cost_price} onChange={e => setFormData({...formData, cost_price: e.target.value})} className={inputCls} placeholder="Optional (needed for Profit Reports)" readOnly={showComboBuilder} />
                </div>
                {!showComboBuilder && (
                  <div>
                    <label className={labelCls}>Category</label>
                    <input required list="categories" value={formData.category} onChange={e => setFormData({...formData, category: e.target.value})} className={inputCls} placeholder="e.g. Starters" />
                    <datalist id="categories">{categories.map(c => <option key={c} value={c} />)}</datalist>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white/[0.02] border border-white/10 rounded-xl p-3">
                <div>
                  <label className={labelCls}>Swiggy Price (₹) <span className="text-[10px] text-gray-500 normal-case font-normal">(Optional override)</span></label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.swiggy_price}
                    onChange={e => setFormData({ ...formData, swiggy_price: e.target.value })}
                    className={inputCls}
                    placeholder={formData.price ? `Defaults to ₹${formData.price}` : 'Auto falls back to store price'}
                  />
                </div>
                <div>
                  <label className={labelCls}>Zomato Price (₹) <span className="text-[10px] text-gray-500 normal-case font-normal">(Optional override)</span></label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.zomato_price}
                    onChange={e => setFormData({ ...formData, zomato_price: e.target.value })}
                    className={inputCls}
                    placeholder={formData.price ? `Defaults to ₹${formData.price}` : 'Auto falls back to store price'}
                  />
                </div>
              </div>
              <div>
                <label className={labelCls}>Description</label>
                <textarea rows="2" value={formData.description} onChange={e => setFormData({...formData, description: e.target.value})} className={inputCls}></textarea>
              </div>
              {showComboBuilder && (() => {
                const availableItems = menu.filter(m => m.is_available && m.category !== 'Combo Meals' && m.is_veg === formData.is_veg);
                const selectedCount = Object.values(comboSelections).filter(s => s.selected).length;

                const updateSelections = (newSel) => {
                  setComboSelections(newSel);
                  const { description, cost_price } = buildComboState(newSel, menu);
                  setFormData(prev => ({ ...prev, description, cost_price }));
                };

                return (
                  <div className="border border-amber-500/20 rounded-2xl overflow-hidden">
                    {/* Header */}
                    <div className="bg-amber-500/10 px-4 py-3 flex items-center justify-between border-b border-amber-500/20">
                      <div className="flex items-center gap-2">
                        <span className="text-amber-400 font-black text-sm uppercase tracking-widest">Combo Builder</span>
                        {selectedCount > 0 && (
                          <span className="bg-amber-500 text-black text-[10px] font-black px-2 py-0.5 rounded-full">{selectedCount} item{selectedCount !== 1 ? 's' : ''}</span>
                        )}
                      </div>
                      <span className="text-xs text-gray-600">Select items &amp; addons</span>
                    </div>

                    {/* Item list */}
                    <div className="divide-y divide-white/5 max-h-72 overflow-y-auto">
                      {availableItems.map(mi => {
                        const sel = comboSelections[mi.id] || { selected: false, variantIds: new Set() };
                        const hasVariants = mi.variants?.length > 0;

                        const toggleItem = (checked) => {
                          const newSel = { ...comboSelections, [mi.id]: { selected: checked, variantIds: new Set() } };
                          if (!checked) delete newSel[mi.id];
                          updateSelections(newSel);
                        };

                        const toggleVariant = (variantId, checked) => {
                          const current = comboSelections[mi.id] || { selected: true, variantIds: new Set() };
                          const newVariantIds = new Set(current.variantIds);
                          if (checked) newVariantIds.add(variantId);
                          else newVariantIds.delete(variantId);
                          const newSel = { ...comboSelections, [mi.id]: { selected: true, variantIds: newVariantIds } };
                          updateSelections(newSel);
                        };

                        return (
                          <div key={mi.id} className={`transition-colors ${ sel.selected ? 'bg-amber-500/5' : 'hover:bg-white/[0.02]' }`}>
                            {/* Item row */}
                            <label className="flex items-center gap-3 px-4 py-3 cursor-pointer">
                              <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all ${
                                sel.selected ? 'bg-amber-500 border-amber-500' : 'border-white/20 hover:border-amber-500/50'
                              }`}>
                                {sel.selected && <span className="text-black text-xs font-black">✓</span>}
                              </div>
                              <input type="checkbox" checked={!!sel.selected} onChange={e => toggleItem(e.target.checked)} className="hidden" />
                              <div className="flex-1 min-w-0">
                                <span className={`font-bold text-sm ${ sel.selected ? 'text-gray-100' : 'text-gray-400' }`}>{mi.name}</span>
                                {sel.selected && sel.variantIds.size > 0 && (
                                  <span className="ml-2 text-amber-400/70 text-xs">
                                    + {[...sel.variantIds].map(vid => mi.variants?.find(v => v.id === vid)?.name).filter(Boolean).join(' & ')}
                                  </span>
                                )}
                              </div>
                              <span className="text-xs text-gray-600 shrink-0">₹{mi.cost_price || 0}</span>
                            </label>

                            {/* Variant pills — shown only when item is selected AND has variants */}
                            {sel.selected && hasVariants && (
                              <div className="px-4 pb-3 pt-0 flex flex-wrap gap-2 ml-8">
                                <span className="text-[10px] text-gray-600 uppercase tracking-wider self-center mr-1">Addon:</span>
                                {mi.variants.map(v => {
                                  const isVChecked = sel.variantIds.has(v.id);
                                  return (
                                    <button
                                      key={v.id}
                                      type="button"
                                      onClick={() => toggleVariant(v.id, !isVChecked)}
                                      className={`px-3 py-1 rounded-full text-xs font-bold border transition-all ${
                                        isVChecked
                                          ? 'bg-amber-500/20 border-amber-500/40 text-amber-400'
                                          : 'bg-white/5 border-white/10 text-gray-500 hover:border-amber-500/30 hover:text-gray-300'
                                      }`}
                                    >
                                      {v.name}
                                      {isVChecked && <span className="ml-1 text-amber-600">+₹{v.cost_price || 0}</span>}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Preview of description */}
                    {selectedCount > 0 && (
                      <div className="px-4 py-3 bg-black/40 border-t border-white/5">
                        <p className="text-[10px] text-gray-600 uppercase tracking-wider mb-1">Preview</p>
                        {formData.description.split('\n').filter(Boolean).map((line, i) => (
                          <p key={i} className="text-xs text-amber-400/80 font-mono">{line}</p>
                        ))}
                        <p className="text-[10px] text-gray-600 mt-1">Est. cost: ₹{formData.cost_price}</p>
                      </div>
                    )}
                  </div>
                );
              })()}
              <div>
                <label className={labelCls}>Image</label>
                <div onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}
                  className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-all ${
                    isDragging ? 'border-amber-500 bg-amber-500/5' : 'border-white/10 hover:border-white/20'
                  }`} onClick={() => fileInputRef.current?.click()}>
                  <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileInputChange} className="hidden" />
                  {imagePreview ? (
                    <div className="relative">
                      <img src={imagePreview} alt="Preview" className="w-28 h-28 object-cover rounded-xl mx-auto mb-2" />
                      <button type="button" onClick={(e) => { e.stopPropagation(); removeImage(); }} className="absolute top-1 right-1/2 translate-x-14 bg-red-500 text-white rounded-full p-1">
                        <X size={12} />
                      </button>
                      <p className="text-xs text-gray-600">Click or drop to replace</p>
                    </div>
                  ) : (
                    <div className="py-4">
                      <Upload size={22} className="mx-auto text-gray-600 mb-2" />
                      <p className="text-sm text-gray-500">Drag & drop or click to browse</p>
                    </div>
                  )}
                </div>
                <input type="text" value={formData.image_url} onChange={e => { setFormData({...formData, image_url: e.target.value}); if (e.target.value) setImagePreview(e.target.value); }} placeholder="Or paste image URL" className={`${inputCls} mt-2`} />
              </div>
              <div className="pt-2 border-t border-white/10">
                <label className={labelCls}>Tags</label>
                <div className="flex flex-wrap gap-2 mb-2">
                  {formData.tags.map((tag, i) => (
                    <span key={i} className="flex items-center gap-1 bg-amber-500/10 border border-amber-500/20 text-amber-400 px-2.5 py-1 rounded-full text-xs font-bold">
                      {tag}
                      <button type="button" onClick={() => removeTag(tag)} className="hover:text-red-400 transition-colors"><X size={11} /></button>
                    </span>
                  ))}
                </div>
                <input type="text" value={tagInput} onChange={e => setTagInput(e.target.value)} onKeyDown={handleAddTag} placeholder="Type tag + Enter (e.g. Jain, Half Jain, Less Spicy)" className={inputCls} />
                <p className="text-[11px] text-gray-500 mt-1.5">Only tags added here appear as customization options (add <span className="text-amber-400 font-semibold">Jain</span> / <span className="text-amber-400 font-semibold">Half Jain</span> to show Regular / Jain / Half Jain choices).</p>
              </div>
              <div className="flex justify-end gap-3 pt-4 border-t border-white/10">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-5 py-2.5 bg-white/5 border border-white/10 text-gray-400 hover:text-gray-200 rounded-xl font-medium text-sm transition-all">Cancel</button>
                <button type="submit" className="px-5 py-2.5 bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black rounded-xl text-sm uppercase tracking-wider shadow-[0_0_15px_rgba(245,158,11,0.2)] hover:shadow-[0_0_20px_rgba(245,158,11,0.35)] transition-all">Save Item</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isCategoryModalOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setIsCategoryModalOpen(false)}>
          <div className="bg-[#0f0f0f] border border-white/10 rounded-2xl shadow-[0_0_40px_rgba(0,0,0,0.8)] max-w-sm w-full" onClick={e => e.stopPropagation()}>
            <div className="px-6 py-5 border-b border-white/10 flex justify-between items-center">
              <div>
                <h2 className="text-lg font-serif font-black text-gray-100">Reorder Categories</h2>
                <p className="text-xs text-gray-600 mt-0.5">Drag to reorder — this sets the customer menu order.</p>
              </div>
              <button onClick={() => setIsCategoryModalOpen(false)} className="text-gray-600 hover:text-gray-300 bg-white/5 rounded-full p-1.5 transition-colors"><X size={14} /></button>
            </div>
            <div className="p-4 space-y-2 max-h-64 overflow-y-auto">
              {categories.map((cat, i) => (
                <div key={cat} draggable
                  onDragStart={(e) => handleDragStartCat(e, i)}
                  onDragOver={(e) => handleDragOverCat(e, i)}
                  onDrop={(e) => handleDropCat(e, i)}
                  className={`flex items-center gap-3 px-4 py-3 border rounded-xl cursor-move transition-all select-none ${
                    draggedCatIndex === i
                      ? 'opacity-40 border-amber-500/40 bg-amber-500/5 scale-[0.98]'
                      : 'border-white/10 bg-white/5 hover:border-white/20 hover:bg-white/10'
                  }`}
                >
                  <span className="text-gray-600 text-lg leading-none">⋮⋮</span>
                  <span className="font-medium text-gray-300 text-sm">{cat}</span>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-3 border-t border-white/10 px-6 py-4">
              <button onClick={() => setIsCategoryModalOpen(false)} className="px-5 py-2.5 bg-white/5 border border-white/10 text-gray-400 hover:text-gray-200 rounded-xl font-medium text-sm transition-all">Cancel</button>
              <button onClick={saveCategoryOrder} className="px-5 py-2.5 bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black rounded-xl text-sm uppercase tracking-wider transition-all">Save Order</button>
            </div>
          </div>
        </div>
      )}

      {/* Menu Design, Photo Visibility & Delivery App Commission Settings */}
      {isDesignModalOpen && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setIsDesignModalOpen(false)}>
          <div className="bg-[#0f0f0f] border border-white/10 rounded-2xl shadow-[0_0_50px_rgba(0,0,0,0.85)] w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center px-6 py-5 border-b border-white/10">
              <div>
                <h2 className="text-xl font-serif font-black text-gray-100 flex items-center gap-2">
                  <Palette size={20} className="text-violet-400" />
                  <span>Menu Design, Photos & Delivery Apps</span>
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">Updates Customer QR Menu appearance instantly across all devices.</p>
              </div>
              <button onClick={() => setIsDesignModalOpen(false)} className="text-gray-600 hover:text-gray-300 bg-white/5 rounded-full p-1.5 transition-colors">
                <X size={16} />
              </button>
            </div>

            <div className="p-6 space-y-6 overflow-y-auto flex-1">
              {/* Photo Visibility Toggle */}
              <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className={`p-2.5 rounded-xl border ${menuShowPhotos ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400' : 'bg-amber-500/15 border-amber-500/30 text-amber-400'}`}>
                    {menuShowPhotos ? <Eye size={18} /> : <EyeOff size={18} />}
                  </div>
                  <div>
                    <h3 className="font-bold text-gray-100 text-sm">Customer Menu Dish Photos</h3>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {menuShowPhotos
                        ? 'Showing 2×2 visual food photo cards with prices & quick Add buttons.'
                        : 'Clean photo-free typographic 2×2 cards — ideal when dishes do not have photos yet.'}
                    </p>
                  </div>
                </div>
                <div className="flex rounded-xl bg-black/50 border border-white/10 p-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setMenuShowPhotos(true)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${menuShowPhotos ? 'bg-amber-500 text-black' : 'text-gray-400 hover:text-gray-200'}`}
                  >
                    With Photos
                  </button>
                  <button
                    type="button"
                    onClick={() => setMenuShowPhotos(false)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${!menuShowPhotos ? 'bg-amber-500 text-black' : 'text-gray-400 hover:text-gray-200'}`}
                  >
                    Without Photos
                  </button>
                </div>
              </div>

              {/* Selectable Menu Themes (Black & Gold Default Protected + Editable/Deletable Presets + Up to 2 Custom Themes) */}
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-xs font-black uppercase tracking-widest text-gray-400">Choose Customer Menu Theme</h3>
                  {(hiddenPresets.length > 0 || Object.keys(presetOverrides).length > 0) && (
                    <button
                      type="button"
                      disabled={savingDesign}
                      onClick={restoreBuiltInPresets}
                      className="text-[11px] font-bold text-violet-300 hover:text-violet-200 underline cursor-pointer"
                    >
                      Restore Built-in Presets
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {MENU_THEME_LIST.filter(t => !hiddenPresets.includes(t.id)).map((baseT) => {
                    const isDefaultProtected = baseT.id === 'midnight_gold';
                    const ov = !isDefaultProtected ? presetOverrides[baseT.id] : null;
                    const displayName = ov?.name || baseT.name;
                    const swatches = ov
                      ? [ov.bgColor, ov.cardColor, ov.accentColor]
                      : baseT.swatches;
                    const selected = menuTheme === baseT.id;
                    return (
                      <div
                        key={baseT.id}
                        onClick={() => setMenuTheme(baseT.id)}
                        className={`text-left rounded-2xl p-4 border transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                          selected
                            ? 'border-amber-500 bg-amber-500/10 ring-1 ring-amber-500/40'
                            : 'border-white/10 bg-white/[0.03] hover:border-white/25'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between mb-3 gap-1">
                            <div className="flex items-center gap-1.5">
                              {swatches.map((hex, i) => (
                                <span key={`${hex}-${i}`} className="w-4 h-4 rounded-full border border-white/20" style={{ backgroundColor: hex }} />
                              ))}
                            </div>
                            {selected ? (
                              <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-500 text-black">Active</span>
                            ) : isDefaultProtected ? (
                              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-white/10 text-gray-300">Default</span>
                            ) : null}
                          </div>
                          <p className="font-bold text-sm text-gray-100">{displayName}</p>
                          <p className="text-xs text-gray-400 mt-1 leading-snug">{ov ? 'Customized 3-color preset' : baseT.tagline}</p>
                        </div>

                        {!isDefaultProtected && (
                          <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-white/10" onClick={e => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => openThemeBuilderForEdit({
                                id: baseT.id,
                                name: displayName,
                                bgColor: swatches[0],
                                cardColor: swatches[1],
                                accentColor: swatches[2]
                              })}
                              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-gray-300 hover:text-amber-300 transition-colors cursor-pointer"
                              title="Edit 3 theme colors"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              disabled={savingDesign}
                              onClick={() => deleteOrHideTheme(baseT.id)}
                              className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/20 text-gray-400 hover:text-rose-400 transition-colors cursor-pointer"
                              title="Remove theme from list"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Custom 3-Color Themes Section (Save up to 2 Custom Themes) */}
                <div className="bg-white/[0.02] border border-white/10 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <h4 className="text-xs font-black uppercase tracking-widest text-violet-300">
                        Custom 3-Color Themes ({customThemes.length}/2 Saved)
                      </h4>
                      <p className="text-[11px] text-gray-500 mt-0.5">Pick or enter hex codes for Background, Card &amp; Accent colors (up to 2 saved custom themes).</p>
                    </div>
                    {customThemes.length < 2 && !showThemeBuilder && (
                      <button
                        type="button"
                        onClick={openThemeBuilderForNew}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-500/15 border border-violet-500/35 text-violet-200 hover:bg-violet-500/25 text-xs font-bold cursor-pointer"
                      >
                        <Plus size={13} /> Add 3-Color Theme
                      </button>
                    )}
                  </div>

                  {customThemes.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {customThemes.map((ct) => {
                        const selected = menuTheme === ct.id;
                        return (
                          <div
                            key={ct.id}
                            onClick={() => setMenuTheme(ct.id)}
                            className={`rounded-xl p-3.5 border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                              selected
                                ? 'border-amber-500 bg-amber-500/10 ring-1 ring-amber-500/35'
                                : 'border-white/10 bg-black/40 hover:border-white/25'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 mb-1.5">
                                {[ct.bgColor, ct.cardColor, ct.accentColor].map((hex, i) => (
                                  <span key={`${ct.id}-${i}`} className="w-4 h-4 rounded-full border border-white/20" style={{ backgroundColor: hex }} />
                                ))}
                                {selected && <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full bg-amber-500 text-black ml-1">Active</span>}
                              </div>
                              <p className="font-bold text-sm text-gray-100 truncate">{ct.name}</p>
                              <p className="text-[10px] font-mono text-gray-500">{ct.bgColor} · {ct.cardColor} · {ct.accentColor}</p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => openThemeBuilderForEdit(ct)}
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-gray-300 hover:text-amber-300 cursor-pointer"
                                title="Edit custom theme"
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                type="button"
                                disabled={savingDesign}
                                onClick={() => deleteOrHideTheme(ct.id)}
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/20 text-gray-400 hover:text-rose-400 cursor-pointer"
                                title="Delete custom theme"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {showThemeBuilder && (() => {
                    const pBg = normalizeHex(themeDraft.bgColor, '#121212');
                    const pCard = normalizeHex(themeDraft.cardColor, '#1d1d1d');
                    const pAcc = normalizeHex(themeDraft.accentColor, '#f59e0b');
                    const pCardText = isLightColor(pCard) ? '#18181b' : '#f4f4f5';
                    const pAccText = isLightColor(pAcc) ? '#111827' : '#ffffff';
                    return (
                      <div className="rounded-2xl border border-violet-500/30 bg-black/50 p-4 space-y-4">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-black uppercase tracking-wider text-violet-300">
                            {editingThemeTarget ? 'Edit 3-Color Theme' : 'New 3-Color Theme'}
                          </span>
                          <button type="button" onClick={() => setShowThemeBuilder(false)} className="text-xs text-gray-400 hover:text-white cursor-pointer">Close</button>
                        </div>

                        <div>
                          <label className="text-[11px] font-bold text-gray-400 block mb-1">Theme Name</label>
                          <input
                            type="text"
                            value={themeDraft.name}
                            onChange={e => setThemeDraft(prev => ({ ...prev, name: e.target.value }))}
                            placeholder="e.g. House Gold, Cafe Cream"
                            className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-gray-100 outline-none focus:border-violet-400"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          {[
                            { key: 'bgColor', label: '1. Background' },
                            { key: 'cardColor', label: '2. Card Surface' },
                            { key: 'accentColor', label: '3. Accent / CTA' }
                          ].map(field => (
                            <div key={field.key} className="bg-white/[0.03] border border-white/10 rounded-xl p-2.5">
                              <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-1.5">{field.label}</label>
                              <div className="flex items-center gap-2">
                                <input
                                  type="color"
                                  value={normalizeHex(themeDraft[field.key], '#0d0d0d')}
                                  onChange={e => setThemeDraft(prev => ({ ...prev, [field.key]: e.target.value }))}
                                  className="w-9 h-9 rounded-lg border border-white/20 bg-transparent cursor-pointer p-0 shrink-0"
                                />
                                <input
                                  type="text"
                                  value={themeDraft[field.key]}
                                  onChange={e => setThemeDraft(prev => ({ ...prev, [field.key]: e.target.value }))}
                                  className="w-full bg-black/50 border border-white/10 rounded-lg px-2 py-1.5 text-xs font-mono text-gray-200 outline-none"
                                  placeholder="#0d0d0d"
                                />
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Live Preview Box */}
                        <div className="rounded-xl p-3 border border-white/10" style={{ backgroundColor: pBg }}>
                          <p className="text-[10px] uppercase tracking-widest font-bold mb-2" style={{ color: isLightColor(pBg) ? '#52525b' : '#a1a1aa' }}>
                            Live 3-Color Preview
                          </p>
                          <div className="rounded-xl p-3 flex items-center justify-between gap-3 border" style={{ backgroundColor: pCard, borderColor: `${pAcc}44`, color: pCardText }}>
                            <div>
                              <p className="font-bold text-sm" style={{ color: pCardText }}>Margherita Pizza</p>
                              <p className="font-black text-sm mt-0.5" style={{ color: pAcc }}>From ₹199</p>
                            </div>
                            <span className="px-3 py-1.5 rounded-lg text-xs font-black" style={{ backgroundColor: pAcc, color: pAccText }}>
                              ADD +
                            </span>
                          </div>
                        </div>

                        <div className="flex justify-end gap-2">
                          <button type="button" onClick={() => setShowThemeBuilder(false)} className="px-4 py-2 rounded-xl bg-white/5 text-gray-400 text-xs font-bold cursor-pointer">
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={savingDesign}
                            onClick={saveThemeFromBuilder}
                            className="px-4 py-2 rounded-xl bg-violet-500 hover:bg-violet-400 text-white text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-50"
                          >
                            {savingDesign ? 'Saving...' : 'Save & Apply Theme'}
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Platform Commission % Defaults */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <Truck size={14} className="text-orange-400" />
                  <h3 className="text-xs font-black uppercase tracking-widest text-gray-400">Default Delivery App Commission (%)</h3>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {['Swiggy', 'Zomato', 'MagicPin', 'Uber Eats'].map((plat) => (
                    <div key={plat} className="bg-white/[0.03] border border-white/10 rounded-xl p-3">
                      <label className="text-[11px] font-bold text-gray-400 block mb-1.5">{plat} %</label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        value={platformCommissions[plat] ?? 0}
                        onChange={(e) => setPlatformCommissions(prev => ({ ...prev, [plat]: Number(e.target.value) || 0 }))}
                        className="w-full bg-black/50 border border-white/10 rounded-lg px-2.5 py-1.5 text-sm font-bold text-amber-400 outline-none focus:border-amber-500"
                      />
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-gray-500 mt-2">
                  Used automatically when placing Swiggy / Zomato orders in Admin & Waiter POS to compute Commission & Net Store Payout.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-3 border-t border-white/10 px-6 py-4 bg-[#0b0b0b]">
              <button onClick={() => setIsDesignModalOpen(false)} className="px-5 py-2.5 bg-white/5 border border-white/10 text-gray-400 hover:text-gray-200 rounded-xl font-medium text-sm transition-all">Cancel</button>
              <button
                type="button"
                disabled={savingDesign}
                onClick={saveDesignSettings}
                className="px-6 py-2.5 bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black rounded-xl text-sm uppercase tracking-wider transition-all disabled:opacity-50"
              >
                {savingDesign ? 'Saving...' : 'Save Design Settings'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default MenuManagementPage;
