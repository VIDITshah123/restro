export const DEFAULT_CHARGES = [
  { id: 'cgst', name: 'CGST', type: 'percent', rate: 2.5, enabled: true, applyTo: 'all' },
  { id: 'sgst', name: 'SGST', type: 'percent', rate: 2.5, enabled: true, applyTo: 'all' },
  { id: 'service_charge', name: 'Service Charge', type: 'fixed', rate: 10, enabled: true, applyTo: 'dine_in' }
];

export const DEFAULT_BILLING_CONFIG = {
  taxesEnabled: true,
  charges: DEFAULT_CHARGES,
  restaurantName: 'Yummy Bites',
  gstin: '27AAAAA1111A1Z1'
};

export const computeTaxesAndCharges = (netSubtotal, orderType = 'dine_in', config = DEFAULT_BILLING_CONFIG) => {
  const cleanNet = Math.max(0, parseFloat(netSubtotal) || 0);
  const effectiveConfig = config || DEFAULT_BILLING_CONFIG;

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
