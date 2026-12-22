export const parseDishTags = (item, pureVeg = false) => {
  let rawTags = [];
  try {
    rawTags = item?.tags
      ? (typeof item.tags === 'string' ? JSON.parse(item.tags) : item.tags)
      : [];
  } catch {
    rawTags = [];
  }
  return (Array.isArray(rawTags) ? rawTags : [])
    .map((t) => String(t || '').trim())
    .filter((t) => {
      if (!t) return false;
      const low = t.toLowerCase();
      if (pureVeg && (low === 'non veg' || low === 'non-veg' || low === 'egg')) return false;
      return true;
    });
};

export const getDishTagOptions = (item, pureVeg = false) => {
  const tags = parseDishTags(item, pureVeg);
  const hasJain = tags.some((t) => t.toLowerCase() === 'jain');
  const hasHalfJain = tags.some((t) => {
    const low = t.toLowerCase();
    return low === 'half jain' || low === 'half-jain';
  });

  const prepChoices = [];
  if (hasJain || hasHalfJain) {
    prepChoices.push('Regular');
    if (hasJain) prepChoices.push('Jain');
    if (hasHalfJain) prepChoices.push('Half Jain');
  }

  const extraTags = tags.filter((t) => {
    const low = t.toLowerCase();
    return !['regular', 'jain', 'half jain', 'half-jain'].includes(low);
  });

  return {
    hasJain,
    hasHalfJain,
    hasPrepOptions: prepChoices.length > 0,
    prepChoices,
    extraTags
  };
};

export const getDishSizes = (item) =>
  (item?.variants || []).filter((v) => (v.variant_type || 'addon') === 'size');

export const getDishPreps = (item) =>
  (item?.variants || []).filter((v) => (v.variant_type || 'addon') === 'prep');

export const getDefaultDishPrep = (item) => {
  const preps = getDishPreps(item);
  if (preps.length === 0) return null;
  return preps.find((p) => Number(p.is_default) === 1) || preps[0];
};

export const getDishAddons = (item) =>
  (item?.variants || []).filter((v) => {
    const t = v.variant_type || 'addon';
    return t !== 'size' && t !== 'prep';
  });

export const getPlatformFieldKey = (platform) => {
  const lower = String(platform || '').trim().toLowerCase();
  if (lower.includes('swiggy')) return 'swiggy_price';
  if (lower.includes('zomato')) return 'zomato_price';
  return null;
};

export const getEffectiveUnitPrice = (entity, platform = null) => {
  if (!entity) return 0;
  const key = getPlatformFieldKey(platform);
  if (key && entity[key] !== null && entity[key] !== undefined && Number(entity[key]) > 0) {
    return parseFloat(Number(entity[key]).toFixed(2));
  }
  return parseFloat((Number(entity.price) || 0).toFixed(2));
};

export const getDisplayBasePrice = (item, platform = null) => {
  const sizes = getDishSizes(item);
  if (sizes.length > 0) {
    const prices = sizes.map((s) => getEffectiveUnitPrice(s, platform));
    return Math.min(...prices);
  }
  return getEffectiveUnitPrice(item, platform);
};

export const parseSizePricesMap = (prep) => {
  if (!prep || !prep.size_prices) return {};
  if (typeof prep.size_prices === 'object' && !Array.isArray(prep.size_prices)) {
    return prep.size_prices;
  }
  try {
    const parsed = JSON.parse(prep.size_prices);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

export const getPrepUnitPrice = (prep, selectedSize = null, platform = null) => {
  if (!prep) return 0;
  if (selectedSize) {
    const map = parseSizePricesMap(prep);
    const idKey = selectedSize.id !== undefined ? String(selectedSize.id) : null;
    const nameKey = selectedSize.name ? String(selectedSize.name).trim() : null;
    const matched = (idKey && map[idKey] !== undefined)
      ? map[idKey]
      : (nameKey && map[nameKey] !== undefined ? map[nameKey] : undefined);
    if (matched !== undefined && matched !== null && matched !== '' && Number.isFinite(Number(matched))) {
      return parseFloat(Math.max(0, Number(matched)).toFixed(2));
    }
  }
  return getEffectiveUnitPrice(prep, platform);
};

export const computeCustomizedUnitTotals = ({
  item,
  selectedSize = null,
  selectedPrep = null,
  selectedAddons = [],
  platform = null
}) => {
  const sizes = getDishSizes(item);
  const sizeRequired = sizes.length > 0 && !selectedSize;

  const basePrice = sizeRequired
    ? null
    : (selectedSize
      ? getEffectiveUnitPrice(selectedSize, platform)
      : getEffectiveUnitPrice(item, platform));

  const prepPrice = sizeRequired || !selectedPrep
    ? 0
    : getPrepUnitPrice(selectedPrep, selectedSize, platform);

  const addonsTotal = (selectedAddons || []).reduce(
    (sum, a) => sum + getEffectiveUnitPrice(a, platform),
    0
  );

  const baseCost = selectedSize
    ? (Number(selectedSize.cost_price) > 0 ? Number(selectedSize.cost_price) : Number(item?.cost_price) || 0)
    : (sizes.length > 0 ? 0 : (Number(item?.cost_price) || 0));

  const prepCost = selectedPrep ? (Number(selectedPrep.cost_price) || 0) : 0;

  const addonsCost = (selectedAddons || []).reduce(
    (sum, a) => sum + (Number(a.cost_price) || 0),
    0
  );

  return {
    sizeRequired,
    basePrice: basePrice === null ? null : parseFloat(basePrice.toFixed(2)),
    prepPrice: parseFloat(prepPrice.toFixed(2)),
    addonsTotal: parseFloat(addonsTotal.toFixed(2)),
    unitPrice: basePrice === null ? null : parseFloat((basePrice + prepPrice + addonsTotal).toFixed(2)),
    unitCost: parseFloat((baseCost + prepCost + addonsCost).toFixed(2))
  };
};

export const formatCustomizationNotes = ({
  selectedSize = null,
  selectedPrep = null,
  prepChoice = 'Regular',
  selectedExtraTags = [],
  noMushroom = false,
  selectedAddons = [],
  customNote = ''
}) => {
  const parts = [];
  if (selectedSize?.name) parts.push(`Size: ${selectedSize.name}`);
  if (selectedPrep?.name) parts.push(selectedPrep.name);
  if (prepChoice && prepChoice !== 'Regular') parts.push(prepChoice);
  if (selectedExtraTags && selectedExtraTags.length > 0) {
    parts.push(...selectedExtraTags);
  }
  if (noMushroom) parts.push('Without Mushroom');
  if (selectedAddons && selectedAddons.length > 0) {
    parts.push(`Add-ons: ${selectedAddons.map((a) => a.name).join(', ')}`);
  }
  if (customNote && customNote.trim()) {
    parts.push(customNote.trim());
  }
  return parts.join(' | ');
};

export const serializeVariantsForSheet = (variants = []) => {
  return (variants || [])
    .map((v) => {
      const name = String(v.name || '').trim();
      const price = Number(v.price) || 0;
      if (!name) return null;
      const co = Number(v.cost_price) > 0 ? Number(v.cost_price) : 0;
      const isDef = Number(v.is_default) === 1;
      if (co === 0 && !isDef) {
        return `${name}:${price}`;
      }
      if (!isDef) {
        return `${name}:${price}:${co}`;
      }
      return `${name}:${price}:${co}:Default`;
    })
    .filter(Boolean)
    .join(' | ');
};

export const parseVariantsFromSheet = (rawValue, variantType = 'addon', isLegacyVariantsCol = false) => {
  if (!rawValue || typeof rawValue !== 'string') return [];
  return rawValue
    .split('|')
    .map((chunk) => {
      const parts = chunk.split(':').map((p) => p.trim());
      const name = parts[0];
      const rawPrice = parts[1];
      const price = rawPrice === undefined || rawPrice === '' ? (variantType === 'prep' ? 0 : NaN) : parseFloat(rawPrice);
      if (!name || !Number.isFinite(price)) return null;

      // Support clean 2..4 part format: Name:SellingPrice[:CostPrice[:Default]]
      if (isLegacyVariantsCol || parts.length <= 4) {
        const p2 = parts[2] !== undefined ? parts[2] : '';
        const p3 = parts[3] !== undefined ? parts[3] : '';
        const p2Low = p2.toLowerCase();
        const p3Low = p3.toLowerCase();
        const p2IsDef = variantType === 'prep' && ['default', 'yes', 'true'].includes(p2Low);
        const p3IsDef = variantType === 'prep' && ['default', 'yes', '1', 'true'].includes(p3Low);
        const cost_price = !p2IsDef && p2 !== '' && Number.isFinite(Number(p2)) ? Math.max(0, parseFloat(p2)) : 0;
        const is_default = (p2IsDef || p3IsDef) ? 1 : 0;
        return {
          name,
          variant_type: variantType,
          price,
          swiggy_price: null,
          zomato_price: null,
          cost_price,
          is_default
        };
      }

      // Legacy 5..6 part format: Name:SellingPrice:Swiggy:Zomato:CostPrice[:Default]
      const swiggy_price = parts[2] !== undefined && parts[2] !== '' && Number.isFinite(Number(parts[2])) ? parseFloat(parts[2]) : null;
      const zomato_price = parts[3] !== undefined && parts[3] !== '' && Number.isFinite(Number(parts[3])) ? parseFloat(parts[3]) : null;
      const cost_price = parts[4] !== undefined && parts[4] !== '' && Number.isFinite(Number(parts[4])) ? Math.max(0, parseFloat(parts[4])) : 0;
      const defRaw = String(parts[5] || '').trim().toLowerCase();
      const is_default = variantType === 'prep' && ['default', 'yes', '1', 'true'].includes(defRaw) ? 1 : 0;

      return {
        name,
        variant_type: variantType,
        price,
        swiggy_price,
        zomato_price,
        cost_price,
        is_default
      };
    })
    .filter(Boolean);
};
