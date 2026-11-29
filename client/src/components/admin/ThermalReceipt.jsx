import { toISTFull } from '../../lib/utils';
import { computeTaxesAndCharges, DEFAULT_BILLING_CONFIG } from '../../utils/taxConfig';

const ThermalReceipt = ({
  tableNumber,
  orders = [],
  grandTotal: _grandTotal = 0,
  discountAmount = 0,
  discountReason = '',
  taxBreakdown: providedBreakdown = null,
  billingConfig = null,
  restaurantName,
  gstin,
  paymentMethod = 'Cash',
  waiterName,
  orderType,
  onlinePlatform,
  customerName,
  customerPhone,
  customerAddress
}) => {
    if (!orders || orders.length === 0) return null;

    const firstOrder = orders[0] || {};
    const effectiveOrderType = orderType || firstOrder.order_type || 'dine_in';
    const effectiveOnlinePlatform = onlinePlatform || firstOrder.online_platform || '';
    const effectiveCustomerName = customerName || firstOrder.customer_name || '';
    const effectiveCustomerPhone = customerPhone || firstOrder.customer_phone || '';
    const effectiveCustomerAddress = customerAddress || firstOrder.customer_address || '';

    let effectiveTableLabel = tableNumber;
    if (effectiveOrderType === 'takeaway') effectiveTableLabel = 'Takeaway';
    if (effectiveOrderType === 'delivery') effectiveTableLabel = 'Free Home Delivery';

    const consolidatedItems = {};
    orders.forEach(order => {
      order.items?.forEach(item => {
        const key = `${item.name}-${item.special_notes || ''}-${item.is_complimentary ? 'comp' : 'paid'}`;
        if (consolidatedItems[key]) {
          consolidatedItems[key].quantity += item.quantity;
        } else {
          consolidatedItems[key] = {
            name: item.name,
            special_notes: item.special_notes,
            price: item.price,
            quantity: item.quantity,
            is_veg: item.is_veg,
            is_complimentary: item.is_complimentary
          };
        }
      });
    });

    const itemsList = Object.values(consolidatedItems);
    const subtotal = itemsList.reduce((acc, item) => acc + (item.price * item.quantity), 0);
    const effectiveDiscount = Math.min(subtotal, parseFloat(discountAmount) || 0);
    const netSubtotal = Math.max(0, subtotal - effectiveDiscount);

    const activeConfig = billingConfig || DEFAULT_BILLING_CONFIG;
    const computedTax = Array.isArray(providedBreakdown)
      ? {
          breakdown: providedBreakdown,
          taxAmount: providedBreakdown.reduce((s, b) => s + (Number(b.amount) || 0), 0),
          grandTotal: parseFloat((netSubtotal + providedBreakdown.reduce((s, b) => s + (Number(b.amount) || 0), 0)).toFixed(2))
        }
      : computeTaxesAndCharges(netSubtotal, effectiveOrderType, activeConfig);

    const effectiveBrand = restaurantName || activeConfig.restaurantName || 'Yummy Bites';
    const effectiveGstin = gstin !== undefined ? gstin : activeConfig.gstin;
    const calculatedGrandTotal = computedTax.grandTotal;

    const receiptDate = orders[0]?.placed_at ? toISTFull(orders[0].placed_at) : toISTFull(new Date().toISOString());

    const mockQrCode = (
      <svg className="w-20 h-20 mx-auto opacity-80 text-black" viewBox="0 0 100 100" fill="currentColor">
        <path d="M0 0h30v30H0zm10 10h10v10H10zm60-10h30v30H70zm10 10h10v10H80zM0 70h30v30H0zm10 10h10v10H10zm60 10V70h10v10h10v10zm20-20h10v10H90zm-10-10H70v10h10zm0 10h10v10H80z" />
        <path d="M35 5h10v10H35zm0 20h10v10H35zm20-20h10v10H55zm0 20h10v10H55zM5 35h10v10H5zm20 0h10v10H25zm20 0h10v10H45zm20 0h10v10H65zm20 0h10v10H85zm-80 20h10v10H5zm20 0h10v10H25zm20 0h10v10H45zm20 0h10v10H65zm20 0h10v10H85z" />
      </svg>
    );

    return (
      <div id="print-receipt-area" className="font-mono text-black bg-white p-6 max-w-[80mm] mx-auto text-xs leading-normal">
        <div className="text-center mb-4">
          <h1 className="text-lg font-bold tracking-wider uppercase">{effectiveBrand}</h1>
          <p className="text-[10px] text-gray-700">123 Gourmet Boulevard, Tech City</p>
          <p className="text-[10px] text-gray-700">
            Tel: +91 98765 43210{effectiveGstin ? ` | GSTIN: ${effectiveGstin}` : ''}
          </p>
          <p className="my-2 border-b border-dashed border-black"></p>
          <h2 className="text-sm font-bold tracking-tight">TAX INVOICE</h2>
        </div>

        <div className="space-y-1 mb-3">
          <div className="flex justify-between">
            <span>Order Channel:</span>
            <span className="font-bold">{effectiveTableLabel || 'Dine-In'}</span>
          </div>
          {effectiveOnlinePlatform && (
            <div className="flex justify-between">
              <span>Online Source:</span>
              <span className="font-bold text-[11px]">{effectiveOnlinePlatform}</span>
            </div>
          )}
          {effectiveCustomerName && (
            <div className="flex justify-between">
              <span>Customer:</span>
              <span>{effectiveCustomerName}</span>
            </div>
          )}
          {effectiveCustomerPhone && (
            <div className="flex justify-between">
              <span>Contact:</span>
              <span>{effectiveCustomerPhone}</span>
            </div>
          )}
          {effectiveCustomerAddress && (
            <div className="flex justify-between">
              <span>Address:</span>
              <span className="text-[10px] text-right truncate max-w-[160px]">{effectiveCustomerAddress}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>Date:</span>
            <span>{receiptDate}</span>
          </div>
          <div className="flex justify-between">
            <span>Bill No:</span>
            <span>INV-{orders.map(o => o.order_number || o.id).join('-')}</span>
          </div>
          {waiterName && (
            <div className="flex justify-between">
              <span>Server:</span>
              <span>{waiterName}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>Payment:</span>
            <span className="font-bold uppercase">{paymentMethod}</span>
          </div>
        </div>

        <p className="my-2 border-b border-dashed border-black"></p>

        <div className="space-y-2 mb-3">
          <div className="flex justify-between font-bold">
            <span className="w-1/2">Item Description</span>
            <span className="w-1/6 text-center">Qty</span>
            <span className="w-1/3 text-right">Amount</span>
          </div>
          <p className="border-b border-dotted border-black/40 my-1"></p>
          {itemsList.map((item, idx) => (
            <div key={idx} className="space-y-0.5">
              <div className="flex justify-between">
                <span className="w-1/2 truncate">
                  {item.name} {item.is_complimentary ? '(COMP)' : ''}
                </span>
                <span className="w-1/6 text-center text-gray-800">x{item.quantity}</span>
                <span className="w-1/3 text-right">
                  {item.is_complimentary ? '₹0.00' : `₹${(item.price * item.quantity).toFixed(2)}`}
                </span>
              </div>
              {item.special_notes && (
                <div className="text-[9px] text-gray-700 italic pl-2">
                  * {item.special_notes}
                </div>
              )}
            </div>
          ))}
        </div>

        <p className="my-2 border-b border-dashed border-black"></p>

        <div className="space-y-1 mb-4">
          <div className="flex justify-between">
            <span>Subtotal:</span>
            <span>₹{subtotal.toFixed(2)}</span>
          </div>
          {effectiveDiscount > 0 && (
            <div className="flex justify-between text-[10px] font-bold">
              <span>Discount{discountReason ? ` (${discountReason})` : ''}:</span>
              <span>-₹{effectiveDiscount.toFixed(2)}</span>
            </div>
          )}
          {computedTax.breakdown.map((b, idx) => (
            <div key={idx} className="flex justify-between text-[10px] text-gray-700">
              <span>{b.name}{b.type === 'percent' ? ` (${b.rate}%)` : ''}:</span>
              <span>₹{Number(b.amount).toFixed(2)}</span>
            </div>
          ))}
          <p className="border-b border-dotted border-black/40 my-1"></p>
          <div className="flex justify-between font-bold text-sm">
            <span>GRAND TOTAL:</span>
            <span>₹{calculatedGrandTotal.toFixed(2)}</span>
          </div>
        </div>

        <p className="my-2 border-b border-dashed border-black"></p>

        <div className="text-center space-y-2 mt-4">
          <p className="font-bold">Thank you for ordering with us!</p>
          <p className="text-[9px] text-gray-700">Scan QR to share your experience</p>
          <div className="my-2 flex justify-center">
            {mockQrCode}
          </div>
          <p className="text-[9px] text-gray-500 uppercase tracking-widest">Powered by Yummy Bites</p>
        </div>
      </div>
    );
  };

export default ThermalReceipt;
