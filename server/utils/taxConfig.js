const { getLicenseConfig } = require('./restaurantConfig');

const DEFAULT_CHARGES = [
  { id: 'cgst', name: 'CGST', type: 'percent', rate: 2.5, enabled: true, applyTo: 'all' },
  { id: 'sgst', name: 'SGST', type: 'percent', rate: 2.5, enabled: true, applyTo: 'all' },
  { id: 'service_charge', name: 'Service Charge', type: 'fixed', rate: 10, enabled: true, applyTo: 'dine_in' }
];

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

const getBillingConfig = (db) => {
  const rows = db.prepare(
    "SELECT key, value FROM restaurant_settings WHERE key IN ('billing_taxes_enabled', 'billing_charges_config', 'restaurant_name', 'gstin', 'pure_veg')"
  ).all();
  const map = Object.fromEntries(rows.map(r => [r.key, r.value]));

  const taxesEnabled = map.billing_taxes_enabled === undefined
    ? true
    : String(map.billing_taxes_enabled).toLowerCase() !== 'false';

  const pureVeg = String(map.pure_veg || 'false').toLowerCase() === 'true';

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
    gstin: map.gstin !== undefined ? map.gstin : '27AAAAA1111A1Z1',
    pureVeg,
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
  validateAndNormalizeCharges,
  getBillingConfig,
  computeTaxesAndCharges
};
