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
