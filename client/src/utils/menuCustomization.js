export const PREP_CHOICES = ['Regular', 'Jain', 'Half Jain'];

export const QUICK_KITCHEN_NOTES = [
  'Less Spicy',
  'Extra Spicy',
  'Less Oil',
  'No Onion / Garlic',
  'Extra Crispy'
];

export const getDishSizes = (item) =>
  (item?.variants || []).filter((v) => (v.variant_type || 'addon') === 'size');

export const getDishAddons = (item) =>
  (item?.variants || []).filter((v) => (v.variant_type || 'addon') !== 'size');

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

export const computeCustomizedUnitTotals = ({
  item,
  selectedSize = null,
  selectedAddons = [],
  platform = null
}) => {
  const basePrice = selectedSize
    ? getEffectiveUnitPrice(selectedSize, platform)
    : getEffectiveUnitPrice(item, platform);

  const addonsTotal = (selectedAddons || []).reduce(
    (sum, a) => sum + getEffectiveUnitPrice(a, platform),
    0
  );

  const baseCost = selectedSize
    ? (Number(selectedSize.cost_price) > 0 ? Number(selectedSize.cost_price) : Number(item?.cost_price) || 0)
    : Number(item?.cost_price) || 0;

  const addonsCost = (selectedAddons || []).reduce(
    (sum, a) => sum + (Number(a.cost_price) || 0),
    0
  );

  return {
    basePrice: parseFloat(basePrice.toFixed(2)),
    addonsTotal: parseFloat(addonsTotal.toFixed(2)),
    unitPrice: parseFloat((basePrice + addonsTotal).toFixed(2)),
    unitCost: parseFloat((baseCost + addonsCost).toFixed(2))
  };
};

export const formatCustomizationNotes = ({
  selectedSize = null,
  prepChoice = 'Regular',
  selectedExtraTags = [],
  noMushroom = false,
  selectedAddons = [],
  customNote = ''
}) => {
  const parts = [];
  if (selectedSize?.name) parts.push(`Size: ${selectedSize.name}`);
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
      const price = Number(v.price);
      if (!name || !Number.isFinite(price)) return null;
      const sw = v.swiggy_price !== null && v.swiggy_price !== undefined && v.swiggy_price !== '' ? Number(v.swiggy_price) : null;
      const zo = v.zomato_price !== null && v.zomato_price !== undefined && v.zomato_price !== '' ? Number(v.zomato_price) : null;
      const co = Number(v.cost_price) > 0 ? Number(v.cost_price) : 0;
      if (sw === null && zo === null && co === 0) {
        return `${name}:${price}`;
      }
      return `${name}:${price}:${sw ?? ''}:${zo ?? ''}:${co || ''}`;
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
      const price = parseFloat(parts[1]);
      if (!name || !Number.isFinite(price)) return null;

      if (isLegacyVariantsCol && parts.length <= 3) {
        return {
          name,
          variant_type: variantType,
          price,
          swiggy_price: null,
          zomato_price: null,
          cost_price: parts[2] ? (parseFloat(parts[2]) || 0) : 0
        };
      }

      const swiggy_price = parts[2] !== undefined && parts[2] !== '' && Number.isFinite(Number(parts[2])) ? parseFloat(parts[2]) : null;
      const zomato_price = parts[3] !== undefined && parts[3] !== '' && Number.isFinite(Number(parts[3])) ? parseFloat(parts[3]) : null;
      const cost_price = parts[4] !== undefined && parts[4] !== '' && Number.isFinite(Number(parts[4])) ? Math.max(0, parseFloat(parts[4])) : 0;

      return {
        name,
        variant_type: variantType,
        price,
        swiggy_price,
        zomato_price,
        cost_price
      };
    })
    .filter(Boolean);
};
