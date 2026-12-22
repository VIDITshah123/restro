const { getLicenseConfig } = require('./restaurantConfig');

const DEFAULT_CHARGES = [
  { id: 'cgst', name: 'CGST', type: 'percent', rate: 2.5, enabled: true, applyTo: 'all' },
  { id: 'sgst', name: 'SGST', type: 'percent', rate: 2.5, enabled: true, applyTo: 'all' },
  { id: 'service_charge', name: 'Service Charge', type: 'fixed', rate: 10, enabled: true, applyTo: 'dine_in' }
];

const DEFAULT_PLATFORM_COMMISSIONS = {
  Swiggy: 22,
  Zomato: 22,
  MagicPin: 15,
  'Uber Eats': 20,
  Other: 0
};

const VALID_MENU_THEMES = new Set(['midnight_gold', 'ivory_bistro', 'botanical_fresh']);
const EDITABLE_PRESET_THEMES = new Set(['ivory_bistro', 'botanical_fresh']);
const VALID_DIETARY_MODES = new Set(['pure_veg', 'veg_jain', 'all']);

const normalizeTimeHHMM = (raw, fallback = '04:00') => {
  const m = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  const h = Math.min(23, Math.max(0, parseInt(m[1], 10)));
  const min = Math.min(59, Math.max(0, parseInt(m[2], 10)));
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
};

const normalizeHexColor = (val, fallback = '#0d0d0d') => {
  const s = String(val || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
  }
  return fallback;
};

const validateAndNormalizeCustomThemes = (rawList) => {
  if (!Array.isArray(rawList)) {
    throw new Error('Custom themes must be a list.');
  }
  if (rawList.length > 2) {
    throw new Error('You can save up to 2 custom 3-color themes.');
  }
  return rawList.map((t, idx) => {
    const rawName = String(t?.name || `Custom Theme ${idx + 1}`).trim();
    const cleanIdRaw = String(t?.id || `custom_${idx + 1}`)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_');
    const id = cleanIdRaw.startsWith('custom_') ? cleanIdRaw : `custom_${cleanIdRaw || (idx + 1)}`;
    return {
      id,
      name: rawName || `Custom Theme ${idx + 1}`,
      bgColor: normalizeHexColor(t?.bgColor, '#0d0d0d'),
      cardColor: normalizeHexColor(t?.cardColor, '#181818'),
      accentColor: normalizeHexColor(t?.accentColor, '#f59e0b')
    };
  });
};

const VALID_SCOPES = new Set(['all', 'dine_in', 'takeaway', 'delivery']);
const VALID_TYPES = new Set(['percent', 'fixed']);

const validateAndNormalizeCharges = (rawList) => {
  if (!Array.isArray(rawList)) {
    throw new Error('Billing charges configuration must be a list.');
  }

  return rawList.map((item, idx) => {
    const name = String(item?.name || '').trim();
    if (!name) {
      throw new Error(`Tax / charge #${idx + 1} requires a valid name.`);
    }
    const type = VALID_TYPES.has(item?.type) ? item.type : null;
    if (!type) {
      throw new Error(`Invalid type for "${name}". Use "percent" or "fixed".`);
    }
    const rate = Number(item?.rate);
    if (!Number.isFinite(rate) || rate < 0) {
      throw new Error(`Rate / amount for "${name}" must be 0 or greater.`);
    }
    if (type === 'percent' && rate > 100) {
      throw new Error(`Percentage rate for "${name}" cannot exceed 100%.`);
    }
    const applyTo = VALID_SCOPES.has(item?.applyTo) ? item.applyTo : 'all';
    const rawId = String(item?.id || name.toLowerCase().replace(/[^a-z0-9]+/g, '_')).replace(/^_+|_+$/g, '');

    return {
      id: rawId || `charge_${idx + 1}`,
      name,
      type,
      rate: parseFloat(rate.toFixed(2)),
      enabled: Boolean(item?.enabled !== false),
      applyTo
    };
  });
};

const validateAndNormalizeHiddenPresets = (rawList) => {
  if (!Array.isArray(rawList)) return [];
  return [...new Set(rawList.map(x => String(x || '').trim()).filter(id => EDITABLE_PRESET_THEMES.has(id)))];
};

const validateAndNormalizePresetOverrides = (rawObj) => {
  if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) return {};
  const result = {};
  for (const [id, entry] of Object.entries(rawObj)) {
    if (!EDITABLE_PRESET_THEMES.has(id) || !entry || typeof entry !== 'object') continue;
    result[id] = {
      name: String(entry.name || '').trim() || undefined,
      bgColor: normalizeHexColor(entry.bgColor, '#ffffff'),
      cardColor: normalizeHexColor(entry.cardColor, '#ffffff'),
      accentColor: normalizeHexColor(entry.accentColor, '#c2410c')
    };
  }
  return result;
};

const getBillingConfig = (db) => {
  const rows = db.prepare(
    "SELECT key, value FROM restaurant_settings WHERE key IN ('billing_taxes_enabled', 'billing_charges_config', 'restaurant_name', 'google_review_url', 'gstin', 'pure_veg', 'dietary_mode', 'menu_show_photos', 'menu_theme', 'menu_custom_themes', 'menu_hidden_presets', 'menu_preset_overrides', 'platform_commissions', 'store_closing_time', 'store_is_closed', 'business_cycle_started_at')"
  ).all();
  const map = Object.fromEntries(rows.map(r => [r.key, r.value]));

  const taxesEnabled = map.billing_taxes_enabled === undefined
    ? true
    : String(map.billing_taxes_enabled).toLowerCase() !== 'false';

  const rawMode = String(map.dietary_mode || '').trim().toLowerCase();
  const legacyPureVeg = String(map.pure_veg || 'false').toLowerCase() === 'true';
  const dietaryMode = VALID_DIETARY_MODES.has(rawMode)
    ? rawMode
    : (legacyPureVeg ? 'pure_veg' : 'all');
  const pureVeg = dietaryMode === 'pure_veg' || dietaryMode === 'veg_jain';

  const menuShowPhotos = map.menu_show_photos === undefined
    ? true
    : String(map.menu_show_photos).toLowerCase() !== 'false';

  let customThemes = [];
  if (map.menu_custom_themes) {
    try {
      const parsedThemes = JSON.parse(map.menu_custom_themes);
      if (Array.isArray(parsedThemes)) {
        customThemes = validateAndNormalizeCustomThemes(parsedThemes.slice(0, 2));
      }
    } catch {
      customThemes = [];
    }
  }

  const customIds = new Set(customThemes.map(t => t.id));
  let hiddenPresets = [];
  if (map.menu_hidden_presets) {
    try {
      hiddenPresets = validateAndNormalizeHiddenPresets(JSON.parse(map.menu_hidden_presets));
    } catch {
      hiddenPresets = [];
    }
  }
  let presetOverrides = {};
  if (map.menu_preset_overrides) {
    try {
      presetOverrides = validateAndNormalizePresetOverrides(JSON.parse(map.menu_preset_overrides));
    } catch {
      presetOverrides = {};
    }
  }

  const hiddenSet = new Set(hiddenPresets);
  const menuTheme = ((VALID_MENU_THEMES.has(map.menu_theme) && !hiddenSet.has(map.menu_theme)) || customIds.has(map.menu_theme))
    ? map.menu_theme
    : 'midnight_gold';

  const storeClosingTime = normalizeTimeHHMM(map.store_closing_time, '04:00');
  const storeClosed = String(map.store_is_closed || 'false').toLowerCase() === 'true';
  const businessCycleStartedAt = map.business_cycle_started_at || null;

  let platformCommissions = { ...DEFAULT_PLATFORM_COMMISSIONS };
  if (map.platform_commissions) {
    try {
      const parsedComm = JSON.parse(map.platform_commissions);
      if (parsedComm && typeof parsedComm === 'object' && !Array.isArray(parsedComm)) {
        for (const [k, v] of Object.entries(parsedComm)) {
          const num = Number(v);
          if (Number.isFinite(num) && num >= 0 && num <= 100) {
            platformCommissions[k] = parseFloat(num.toFixed(2));
          }
        }
      }
    } catch {
      platformCommissions = { ...DEFAULT_PLATFORM_COMMISSIONS };
    }
  }

  let charges = DEFAULT_CHARGES;
  if (map.billing_charges_config) {
    try {
      const parsed = JSON.parse(map.billing_charges_config);
      if (Array.isArray(parsed)) {
        charges = parsed;
      }
    } catch {
      charges = DEFAULT_CHARGES;
    }
  }

  const license = getLicenseConfig(db);

  return {
    taxesEnabled,
    charges,
    restaurantName: map.restaurant_name || 'Yummy Bites',
    googleReviewUrl: (map.google_review_url || '').trim(),
    gstin: map.gstin !== undefined ? map.gstin : '27AAAAA1111A1Z1',
    pureVeg,
    dietaryMode,
    menuShowPhotos,
    menuTheme,
    customThemes,
    hiddenPresets,
    presetOverrides,
    storeClosingTime,
    storeClosed,
    businessCycleStartedAt,
    platformCommissions,
    features: license.features,
    limits: license.limits
  };
};

const computeTaxesAndCharges = (netSubtotal, orderType = 'dine_in', config = null) => {
  const cleanNet = Math.max(0, parseFloat(netSubtotal) || 0);
  const effectiveConfig = config || { taxesEnabled: true, charges: DEFAULT_CHARGES };
  if (!effectiveConfig.taxesEnabled || cleanNet <= 0) {
    return {
      taxAmount: 0,
      breakdown: [],
      grandTotal: parseFloat(cleanNet.toFixed(2))
    };
  }

  const breakdown = [];
  for (const ch of (effectiveConfig.charges || [])) {
    if (!ch.enabled) continue;
    const scope = ch.applyTo || 'all';
    if (scope !== 'all' && scope !== orderType) continue;

    const rate = Math.max(0, Number(ch.rate) || 0);
    const amount = ch.type === 'fixed'
      ? parseFloat(rate.toFixed(2))
      : parseFloat(((cleanNet * rate) / 100).toFixed(2));

    breakdown.push({
      id: ch.id,
      name: ch.name,
      type: ch.type,
      rate,
      applyTo: scope,
      amount
    });
  }

  const taxAmount = parseFloat(breakdown.reduce((sum, b) => sum + b.amount, 0).toFixed(2));
  const grandTotal = parseFloat((cleanNet + taxAmount).toFixed(2));

  return { taxAmount, breakdown, grandTotal };
};

module.exports = {
  DEFAULT_CHARGES,
  VALID_MENU_THEMES,
  EDITABLE_PRESET_THEMES,
  VALID_DIETARY_MODES,
  validateAndNormalizeCharges,
  validateAndNormalizeCustomThemes,
  validateAndNormalizeHiddenPresets,
  validateAndNormalizePresetOverrides,
  normalizeTimeHHMM,
  getBillingConfig,
  computeTaxesAndCharges
};
