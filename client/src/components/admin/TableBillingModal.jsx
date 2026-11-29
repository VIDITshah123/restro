import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X, Receipt, Loader2, Printer, Flag, Globe, MapPin, Phone, User,
  Tag, Gift, MessageCircle, Copy, Check, ExternalLink, Percent
} from 'lucide-react';
import { toISTFull } from '../../lib/utils';
import ThermalReceipt from './ThermalReceipt';
import { computeTaxesAndCharges, DEFAULT_BILLING_CONFIG } from '../../utils/taxConfig';

const DISCOUNT_REASONS = [
  'Owner Comp',
  'VIP 10%',
  'Kitchen Delay Apology',
  'Staff Meal',
  'Coupon / Promo',
  'Regular Guest Courtesy',
  'Other'
];

/**
 * Modal for inspecting session orders, customer reports, KOT numbers,
 * applying discounts / complimentary items with mandatory reasons,
 * settling the bill, and sending WhatsApp Digital Receipts + Review Funnel links.
 */
const TableBillingModal = ({
  isOpen,
  onClose,
  selectedTarget,
  billing,
  loading,
  activeReports,
  paymentMethod,
  setPaymentMethod,
  printBill,
  setPrintBill,
  onGenerateBill,
  onToggleComplimentary,
  settledReceipt,
}) => {
  const [discountType, setDiscountType] = useState('none'); // 'none' | 'percent' | 'flat' | 'comp'
  const [discountValue, setDiscountValue] = useState('');
  const [discountReasonPreset, setDiscountReasonPreset] = useState('Owner Comp');
  const [customDiscountReason, setCustomDiscountReason] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [discountError, setDiscountError] = useState('');

  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDiscountType('none');
      setDiscountValue('');
      setDiscountReasonPreset('Owner Comp');
      setCustomDiscountReason('');
      setCouponCode('');
      setDiscountError('');
      setCopiedLink(false);
    }
  }, [isOpen, selectedTarget?.id]);

  useEffect(() => {
    if (settledReceipt?.customerPhone) {
      setWhatsappPhone(settledReceipt.customerPhone);
    } else if (billing?.customerPhone) {
      setWhatsappPhone(billing.customerPhone);
    } else {
      setWhatsappPhone('');
    }
  }, [settledReceipt, billing?.customerPhone]);

  if (!isOpen) return null;

  const grossSubtotal = billing?.subtotal ?? billing?.grandTotal ?? 0;
  const numericVal = Math.max(0, parseFloat(discountValue) || 0);
  let computedDiscount = 0;
  if (discountType === 'percent') {
    computedDiscount = Math.min(grossSubtotal, parseFloat(((grossSubtotal * Math.min(100, numericVal)) / 100).toFixed(2)));
  } else if (discountType === 'flat') {
    computedDiscount = Math.min(grossSubtotal, parseFloat(numericVal.toFixed(2)));
  } else if (discountType === 'comp') {
    computedDiscount = parseFloat(grossSubtotal.toFixed(2));
  }
  const netSubtotal = Math.max(0, parseFloat((grossSubtotal - computedDiscount).toFixed(2)));
  const activeTaxConfig = billing?.billingConfig || DEFAULT_BILLING_CONFIG;
  const taxCalc = computeTaxesAndCharges(netSubtotal, billing?.orderType || 'dine_in', activeTaxConfig);
  const netTotal = taxCalc.grandTotal;
  const effectiveDiscountReason = discountReasonPreset === 'Other' ? customDiscountReason.trim() : discountReasonPreset;

  const handleConfirmGenerate = () => {
    setDiscountError('');
    if ((discountType === 'comp' || (discountType !== 'none' && computedDiscount > 0)) && !effectiveDiscountReason) {
      setDiscountError('Please enter a mandatory reason for applying a discount or comp.');
      return;
    }
    onGenerateBill({
      discountType,
      discountValue: discountType === 'comp' ? 100 : numericVal,
      discountReason: computedDiscount > 0 || discountType === 'comp' ? effectiveDiscountReason : '',
      couponCode: couponCode.trim()
    });
  };

  const kotNumbers = billing?.orders
    ?.flatMap(o => o.kot_numbers || (o.kot_number ? [o.kot_number] : []))
    .filter(Boolean) || [];

  const receiptUrl = settledReceipt
    ? `${window.location.origin}/receipt/${settledReceipt.sessionId}`
    : '';

  const handleSendWhatsApp = () => {
    if (!settledReceipt) return;
    const cleanPhone = whatsappPhone.replace(/\D/g, '');
    const formattedPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
    const lines = [
      `Thank you for dining with *Yummy Bites*!`,
      `Channel: ${settledReceipt.tableLabel}`,
      settledReceipt.discountAmount > 0 ? `Discount Applied: -₹${settledReceipt.discountAmount}` : null,
      `*Total Paid: ₹${settledReceipt.grandTotal}* (${settledReceipt.paymentMethod})`,
      ``,
      `View your itemized receipt & share quick feedback:`,
      receiptUrl
    ].filter(Boolean).join('\n');

    const waUrl = formattedPhone
      ? `https://wa.me/${formattedPhone}?text=${encodeURIComponent(lines)}`
      : `https://wa.me/?text=${encodeURIComponent(lines)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  const handleCopyLink = async () => {
    if (!receiptUrl) return;
    try {
      await navigator.clipboard.writeText(receiptUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch { }
  };

  return (
    <>
      <AnimatePresence>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.96, y: 16 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.96, y: 16 }}
            className="bg-[#0f0f0f] border border-amber-500/20 rounded-none sm:rounded-2xl w-full max-w-2xl h-full sm:h-auto sm:max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-white/10 flex justify-between items-center bg-[#141414] shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center">
                  <Receipt size={18} className="text-amber-500" />
                </div>
                <div>
                  <h2 className="text-lg font-serif font-black text-gray-100 leading-tight">
                    {settledReceipt
                      ? `Bill Settled — ${settledReceipt.tableLabel}`
                      : billing?.tableLabel || selectedTarget?.data?.table_number || 'Table Billing'}
                  </h2>
                  <p className="text-[11px] text-amber-500/70 uppercase tracking-widest font-bold">
                    {settledReceipt ? 'WhatsApp Digital Receipt & Review Funnel' : 'Bill Preview, Discounts & Settlement'}
                  </p>
                </div>
              </div>
              <button
                onClick={onClose}
                className="p-2 rounded-xl text-gray-500 hover:text-gray-200 hover:bg-white/5 transition-colors cursor-pointer"
                aria-label="Close billing modal"
              >
                <X size={18} />
              </button>
            </div>

            {/* Post-Settlement WhatsApp Receipt & Feedback Screen */}
            {settledReceipt ? (
              <div className="p-6 space-y-5 overflow-y-auto">
                <div className="bg-green-500/10 border border-green-500/30 rounded-2xl p-5 text-center space-y-1.5">
                  <div className="w-11 h-11 rounded-full bg-green-500/20 border border-green-500/40 flex items-center justify-center mx-auto mb-2">
                    <Check size={22} className="text-green-400" />
                  </div>
                  <h3 className="text-lg font-black text-green-300">Payment Settled · ₹{settledReceipt.grandTotal}</h3>
                  <p className="text-xs text-gray-400">
                    Session ID: <span className="font-mono text-gray-300">{settledReceipt.sessionId}</span> · Method: {settledReceipt.paymentMethod}
                  </p>
                </div>

                <div className="bg-[#141414] border border-white/10 rounded-2xl p-5 space-y-4">
                  <div className="flex items-center gap-2 text-amber-400 font-bold text-xs uppercase tracking-widest">
                    <MessageCircle size={15} /> Send Digital Receipt & Google Review Link
                  </div>
                  <p className="text-xs text-gray-400 leading-relaxed">
                    4–5★ customer ratings route straight to Google Maps Reviews; 1–3★ ratings are captured privately in your Admin Reports so issues get fixed before public reviews.
                  </p>

                  <div>
                    <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                      Guest WhatsApp Number (Optional)
                    </label>
                    <input
                      type="tel"
                      value={whatsappPhone}
                      onChange={e => setWhatsappPhone(e.target.value)}
                      placeholder="e.g. 9876543210"
                      className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                    />
                  </div>

                  <div className="flex items-center gap-2 bg-[#0a0a0a] border border-white/5 rounded-xl px-3 py-2 text-xs font-mono text-gray-400">
                    <span className="truncate flex-1">{receiptUrl}</span>
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-gray-200 flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      {copiedLink ? <Check size={12} className="text-green-400" /> : <Copy size={12} />}
                      {copiedLink ? 'Copied' : 'Copy'}
                    </button>
                    <a
                      href={receiptUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-amber-400 flex items-center gap-1 shrink-0"
                    >
                      <ExternalLink size={12} /> Open
                    </a>
                  </div>

                  <div className="flex gap-3 pt-1">
                    <button
                      type="button"
                      onClick={handleSendWhatsApp}
                      className="flex-1 py-3 rounded-xl bg-gradient-to-r from-green-600 to-emerald-500 text-black font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer shadow-[0_0_15px_rgba(34,197,94,0.25)]"
                    >
                      <MessageCircle size={15} /> Send via WhatsApp
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-5 py-3 rounded-xl bg-white/5 border border-white/10 text-gray-300 font-bold text-xs uppercase tracking-wider cursor-pointer hover:bg-white/10"
                    >
                      Done
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* Modal Body */}
                <div className="p-6 overflow-y-auto flex-1 space-y-5">
                  {loading && (
                    <div className="py-16 flex flex-col items-center justify-center gap-3">
                      <Loader2 size={32} className="text-amber-500/60 animate-spin" />
                      <p className="text-xs text-gray-500 uppercase tracking-widest">Loading bill details...</p>
                    </div>
                  )}

                  {!loading && billing && (
                    <>
                      {/* Active customer issues alert */}
                      {activeReports.length > 0 && (
                        <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 flex flex-col gap-2 shadow-[0_0_15px_rgba(239,68,68,0.05)]">
                          <div className="flex items-center gap-2 text-red-400 font-bold text-sm">
                            <Flag size={16} className="text-red-500 animate-pulse" />
                            Active Issues Reported by Customer
                          </div>
                          <div className="space-y-2 max-h-32 overflow-y-auto pr-1">
                            {activeReports.map(rep => (
                              <div key={rep.id} className="text-xs text-gray-300 border-b border-white/5 pb-2 last:border-b-0 last:pb-0">
                                <span className="font-semibold text-white">{rep.type === 'food' ? '🍽️ Food' : '⚠️ Other'}:</span> &quot;{rep.description}&quot;
                                <span className="text-[10px] text-gray-500 block mt-0.5">
                                  {new Date(rep.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Channel & Status Badges */}
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          {billing.orderType === 'takeaway' && (
                            <span className="px-2.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-purple-500/10 text-purple-400 border border-purple-500/20">
                              Takeaway
                            </span>
                          )}
                          {billing.orderType === 'delivery' && (
                            <span className="px-2.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-orange-500/10 text-orange-400 border border-orange-500/20">
                              Free Home Delivery
                            </span>
                          )}
                          {billing.onlinePlatform && (
                            <span className="px-2.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-blue-500/10 text-blue-400 border border-blue-500/20 flex items-center gap-1">
                              <Globe size={11} /> {billing.onlinePlatform}
                            </span>
                          )}
                          {billing.tableStatus && (
                            <span className={`px-2.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${
                              billing.tableStatus === 'occupied'
                                ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                                : billing.tableStatus === 'hold'
                                  ? 'bg-red-500/10 text-red-400 border-red-500/20'
                                  : 'bg-gray-500/10 text-gray-400 border-gray-500/20'
                            }`}>
                              {billing.tableStatus === 'occupied' ? 'Guests Seated' : billing.tableStatus === 'hold' ? 'Active Order' : billing.tableStatus}
                            </span>
                          )}
                        </div>
                        <p className="text-amber-500/70 text-xs uppercase tracking-widest font-bold">
                          {billing.orders.length} order(s) in session
                        </p>
                      </div>

                      {/* Customer Details */}
                      {(billing.customerName || billing.customerPhone || billing.customerAddress) && (
                        <div className="bg-[#141414] border border-white/5 rounded-xl p-3.5 flex flex-wrap gap-4 text-xs">
                          {billing.customerName && (
                            <div className="flex items-center gap-1.5 text-gray-200">
                              <User size={13} className="text-amber-500" />
                              <span className="font-bold">{billing.customerName}</span>
                            </div>
                          )}
                          {billing.customerPhone && (
                            <div className="flex items-center gap-1.5 text-gray-300">
                              <Phone size={13} className="text-amber-500" />
                              <span>{billing.customerPhone}</span>
                            </div>
                          )}
                          {billing.customerAddress && (
                            <div className="flex items-center gap-1.5 text-gray-300 flex-1">
                              <MapPin size={13} className="text-amber-500 shrink-0" />
                              <span className="truncate">{billing.customerAddress}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* KOT Numbers */}
                      {selectedTarget?.type === 'table' && kotNumbers.length > 0 && (
                        <div className="bg-[#141414] border border-amber-500/10 rounded-xl p-3.5">
                          <p className="text-xs text-gray-600 uppercase tracking-widest font-bold mb-1.5">KOT Numbers</p>
                          <div className="flex flex-wrap gap-1.5">
                            {kotNumbers.map((kn, i) => (
                              <span key={i} className="text-xs px-2 py-0.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20 font-mono font-bold">
                                {kn}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Orders Breakdown + Complimentary Item Controls */}
                      {billing.orders.length === 0 ? (
                        <p className="text-gray-600 text-center py-8 text-sm italic">No pending orders for this selection.</p>
                      ) : (
                        <div className="space-y-4">
                          {billing.orders.map(order => (
                            <div key={order.id} className="border border-white/5 rounded-2xl overflow-hidden bg-[#121212]">
                              <div className="bg-black/40 px-4 py-2.5 flex justify-between text-xs text-gray-500 uppercase tracking-widest border-b border-white/5">
                                <span>Order #{order.order_number || order.id}</span>
                                <span>{toISTFull(order.placed_at)}</span>
                              </div>
                              <div className="overflow-x-auto">
                                <table className="w-full text-sm min-w-[420px]">
                                <tbody className="divide-y divide-white/5">
                                  {order.items.map(item => (
                                    <tr key={item.id}>
                                      <td className="px-4 py-2.5 text-gray-300">
                                        <span className={`inline-block w-2 h-2 rounded-full mr-2 ${item.is_veg ? 'bg-green-500' : 'bg-red-500'}`} />
                                        <span className={item.is_complimentary ? 'line-through text-gray-500' : ''}>{item.name}</span>
                                        {item.is_complimentary ? (
                                          <span className="ml-2 text-[10px] bg-purple-500/20 text-purple-300 border border-purple-500/30 px-1.5 py-0.5 rounded font-black uppercase">
                                            COMP · {item.comp_reason}
                                          </span>
                                        ) : null}
                                        {item.special_notes && (
                                          <span className="ml-2 text-xs bg-amber-500/10 text-amber-400 border border-amber-500/20 px-1.5 py-0.5 rounded font-bold">
                                            {item.special_notes}
                                          </span>
                                        )}
                                      </td>
                                      <td className="px-3 py-2.5 text-center text-gray-600 text-xs">×{item.quantity}</td>
                                      <td className="px-3 py-2.5 text-right font-black text-gray-300">
                                        ₹{(item.price * item.quantity).toFixed(0)}
                                      </td>
                                      {onToggleComplimentary && (
                                        <td className="px-3 py-2.5 text-right">
                                          <button
                                            type="button"
                                            onClick={() => onToggleComplimentary(item)}
                                            className={`px-2 py-1 rounded-lg text-[10px] font-bold uppercase border transition-colors cursor-pointer inline-flex items-center gap-1 ${
                                              item.is_complimentary
                                                ? 'bg-purple-500/20 border-purple-500/40 text-purple-300 hover:bg-purple-500/30'
                                                : 'bg-white/5 border-white/10 text-gray-400 hover:text-amber-400 hover:border-amber-500/30'
                                            }`}
                                            title={item.is_complimentary ? 'Revert complimentary' : 'Mark item complimentary'}
                                          >
                                            <Gift size={10} />
                                            {item.is_complimentary ? 'Uncomp' : 'Comp'}
                                          </button>
                                        </td>
                                      )}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                              </div>
                              <div className="px-4 py-2.5 bg-black/40 flex justify-between text-xs font-bold border-t border-white/5">
                                <span className="text-gray-500 uppercase tracking-wider">Order Subtotal</span>
                                <span className="text-amber-500">₹{order.total_amount}</span>
                              </div>
                            </div>
                          ))}

                          {/* Discount, Coupon & Comp Controls */}
                          <div className="bg-[#141414] border border-white/10 rounded-2xl p-4 space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs text-gray-300 font-black uppercase tracking-wider flex items-center gap-1.5">
                                <Tag size={13} className="text-amber-500" /> Discount / Coupon / Owner Comp
                              </span>
                              {computedDiscount > 0 && (
                                <span className="text-xs font-black text-green-400">-₹{computedDiscount}</span>
                              )}
                            </div>

                            <div className="grid grid-cols-4 gap-1.5">
                              {[
                                { id: 'none', label: 'No Discount' },
                                { id: 'percent', label: '% Percent' },
                                { id: 'flat', label: 'Flat ₹' },
                                { id: 'comp', label: '100% Comp' }
                              ].map(opt => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => { setDiscountType(opt.id); setDiscountError(''); }}
                                  className={`py-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                                    discountType === opt.id
                                      ? 'bg-amber-500 text-black border-amber-500'
                                      : 'bg-[#0a0a0a] border-white/10 text-gray-400 hover:text-gray-200'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>

                            {discountType !== 'none' && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                                {(discountType === 'percent' || discountType === 'flat') && (
                                  <div>
                                    <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                                      {discountType === 'percent' ? 'Discount % (0–100)' : 'Flat Discount (₹)'}
                                    </label>
                                    <input
                                      type="number"
                                      min="0"
                                      max={discountType === 'percent' ? 100 : grossSubtotal}
                                      step="any"
                                      value={discountValue}
                                      onChange={e => setDiscountValue(e.target.value)}
                                      placeholder={discountType === 'percent' ? 'e.g. 10' : 'e.g. 150'}
                                      className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3 py-2 text-xs text-gray-200 outline-none focus:border-amber-500/50"
                                    />
                                  </div>
                                )}

                                <div>
                                  <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                                    Reason * (Mandatory Audit Log)
                                  </label>
                                  <select
                                    value={discountReasonPreset}
                                    onChange={e => setDiscountReasonPreset(e.target.value)}
                                    className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3 py-2 text-xs text-gray-200 outline-none focus:border-amber-500/50"
                                  >
                                    {DISCOUNT_REASONS.map(r => (
                                      <option key={r} value={r}>{r}</option>
                                    ))}
                                  </select>
                                </div>

                                {discountReasonPreset === 'Other' && (
                                  <div className="sm:col-span-2">
                                    <input
                                      type="text"
                                      value={customDiscountReason}
                                      onChange={e => setCustomDiscountReason(e.target.value)}
                                      placeholder="Specify mandatory reason..."
                                      className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3 py-2 text-xs text-gray-200 outline-none focus:border-amber-500/50"
                                    />
                                  </div>
                                )}

                                <div className="sm:col-span-2">
                                  <input
                                    type="text"
                                    value={couponCode}
                                    onChange={e => setCouponCode(e.target.value.toUpperCase())}
                                    placeholder="Optional Coupon / Promo Code (e.g. WELCOME10)"
                                    className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3 py-2 text-xs text-gray-200 font-mono outline-none focus:border-amber-500/50"
                                  />
                                </div>
                              </div>
                            )}

                            {discountError && (
                              <p className="text-xs text-red-400 font-semibold">{discountError}</p>
                            )}
                          </div>

                          {/* Totals & Dynamic Tax Breakdown */}
                          <div className="border-t-2 border-amber-500/20 pt-4 space-y-1.5">
                            <div className="flex justify-between text-xs text-gray-400">
                              <span>Items Subtotal</span>
                              <span className="font-mono">₹{grossSubtotal.toFixed(2)}</span>
                            </div>
                            {computedDiscount > 0 && (
                              <div className="flex justify-between text-xs text-green-400 font-bold">
                                <span>Discount ({effectiveDiscountReason || discountType})</span>
                                <span className="font-mono">-₹{computedDiscount.toFixed(2)}</span>
                              </div>
                            )}
                            {!activeTaxConfig.taxesEnabled ? (
                              <div className="flex justify-between items-center text-[11px] text-gray-500 italic">
                                <span>Taxes & Extra Charges Disabled</span>
                                <Link to="/admin/taxes" onClick={onClose} className="text-amber-400 hover:underline not-italic font-semibold flex items-center gap-1">
                                  <Percent size={10} /> Configure
                                </Link>
                              </div>
                            ) : (
                              <>
                                {taxCalc.breakdown.map((b, idx) => (
                                  <div key={idx} className="flex justify-between text-xs text-gray-400">
                                    <span>{b.name} ({b.type === 'percent' ? `${b.rate}%` : `Fixed ₹${b.rate}`})</span>
                                    <span className="font-mono">+₹{b.amount.toFixed(2)}</span>
                                  </div>
                                ))}
                                <div className="flex justify-end">
                                  <Link to="/admin/taxes" onClick={onClose} className="text-[10px] text-amber-400/80 hover:text-amber-300 hover:underline font-semibold flex items-center gap-1">
                                    <Percent size={10} /> Edit Tax / Fee Rules
                                  </Link>
                                </div>
                              </>
                            )}
                            <div className="flex justify-between items-center pt-1.5 border-t border-white/5">
                              <span className="font-serif text-gray-300 tracking-wider text-sm uppercase font-bold">Final Payable Total</span>
                              <span className="text-2xl sm:text-3xl font-black text-amber-500 font-mono">₹{netTotal.toFixed(2)}</span>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Payment Method & Print Option */}
                      <div className="pt-2 space-y-4 border-t border-white/5">
                        <div>
                          <p className="text-xs text-gray-600 uppercase tracking-widest font-bold mb-2">Payment Method</p>
                          <div className="grid grid-cols-3 gap-2">
                            {['Cash', 'Online', 'Card'].map(m => (
                              <button
                                key={m}
                                type="button"
                                onClick={() => setPaymentMethod(m)}
                                className={`py-2.5 rounded-xl border text-sm font-bold uppercase tracking-wider transition-all cursor-pointer ${
                                  paymentMethod === m
                                    ? 'bg-amber-500/20 border-amber-500/40 text-amber-400 shadow-[0_0_10px_rgba(245,158,11,0.1)]'
                                    : 'bg-white/5 border-white/10 text-gray-500 hover:text-gray-300 hover:bg-white/10'
                                }`}
                              >
                                {m}
                              </button>
                            ))}
                          </div>
                        </div>

                        <label className="flex items-center gap-2 cursor-pointer select-none w-fit">
                          <input
                            type="checkbox"
                            checked={printBill}
                            onChange={e => setPrintBill(e.target.checked)}
                            className="w-4 h-4 rounded accent-amber-500 cursor-pointer"
                          />
                          <span className="text-sm text-gray-400 font-medium">Print Bill on Generate</span>
                        </label>
                      </div>
                    </>
                  )}
                </div>

                {/* Modal Footer */}
                {!loading && billing && (
                  <div className="px-4 sm:px-6 py-4 border-t border-white/10 bg-[#141414] flex flex-wrap justify-end gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2.5 rounded-xl border border-white/10 text-gray-400 hover:bg-white/5 text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors"
                    >
                      Close
                    </button>
                    <motion.button
                      whileTap={{ scale: 0.97 }}
                      onClick={() => window.print()}
                      disabled={billing.orders.length === 0}
                      className="flex items-center gap-2 bg-white/5 border border-white/10 text-gray-300 font-bold px-4 py-2.5 rounded-xl hover:bg-white/10 transition-all disabled:opacity-40 disabled:cursor-not-allowed uppercase tracking-wider text-xs cursor-pointer"
                    >
                      <Printer size={14} /> Print Receipt
                    </motion.button>
                    <motion.button
                      whileTap={{ scale: 0.97 }}
                      onClick={handleConfirmGenerate}
                      disabled={billing.orders.length === 0}
                      className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black px-5 py-2.5 rounded-xl shadow-[0_0_15px_rgba(245,158,11,0.2)] hover:shadow-[0_0_20px_rgba(245,158,11,0.35)] transition-all disabled:opacity-40 disabled:cursor-not-allowed uppercase tracking-wider text-xs cursor-pointer"
                    >
                      <Receipt size={14} /> Generate Bill
                    </motion.button>
                  </div>
                )}
              </>
            )}
          </motion.div>
        </motion.div>
      </AnimatePresence>

      {/* Hidden print receipt area */}
      {billing && (
        <ThermalReceipt
          tableNumber={billing.tableLabel}
          orders={billing.orders}
          grandTotal={netTotal}
          discountAmount={computedDiscount}
          discountReason={computedDiscount > 0 ? effectiveDiscountReason : ''}
          taxBreakdown={settledReceipt ? settledReceipt.taxBreakdown : taxCalc.breakdown}
          billingConfig={activeTaxConfig}
          paymentMethod={paymentMethod}
          orderType={billing.orderType}
          onlinePlatform={billing.onlinePlatform}
          customerName={billing.customerName}
          customerPhone={billing.customerPhone}
          customerAddress={billing.customerAddress}
        />
      )}
    </>
  );
};

export default TableBillingModal;
