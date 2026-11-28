import { motion, AnimatePresence } from 'framer-motion';
import {
  X, Receipt, Loader2, Printer, Flag, Globe, MapPin, Phone, User
} from 'lucide-react';
import { toISTFull } from '../../lib/utils';
import ThermalReceipt from './ThermalReceipt';

/**
 * Modal for inspecting session orders, customer reports, KOT numbers,
 * selecting payment method, printing thermal receipt, and generating/settling the bill.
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
}) => {
  if (!isOpen) return null;

  const kotNumbers = billing?.orders
    ?.flatMap(o => o.kot_numbers || (o.kot_number ? [o.kot_number] : []))
    .filter(Boolean) || [];

  return (
    <>
      <AnimatePresence>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.96, y: 16 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.96, y: 16 }}
            className="bg-[#0f0f0f] border border-amber-500/20 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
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
                    {billing?.tableLabel || selectedTarget?.data?.table_number || 'Table Billing'}
                  </h2>
                  <p className="text-[11px] text-amber-500/70 uppercase tracking-widest font-bold">
                    Bill Preview & Settlement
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

                  {/* Orders Breakdown */}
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
                          <table className="w-full text-sm">
                            <tbody className="divide-y divide-white/5">
                              {order.items.map(item => (
                                <tr key={item.id}>
                                  <td className="px-4 py-2.5 text-gray-300">
                                    <span className={`inline-block w-2 h-2 rounded-full mr-2 ${item.is_veg ? 'bg-green-500' : 'bg-red-500'}`} />
                                    {item.name}
                                    {item.special_notes && (
                                      <span className="ml-2 text-xs bg-amber-500/10 text-amber-400 border border-amber-500/20 px-1.5 py-0.5 rounded font-bold">
                                        {item.special_notes}
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-4 py-2.5 text-center text-gray-600 text-xs">×{item.quantity}</td>
                                  <td className="px-4 py-2.5 text-right font-black text-gray-300">₹{item.price * item.quantity}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          <div className="px-4 py-2.5 bg-black/40 flex justify-between text-xs font-bold border-t border-white/5">
                            <span className="text-gray-500 uppercase tracking-wider">Subtotal</span>
                            <span className="text-amber-500">₹{order.total_amount}</span>
                          </div>
                        </div>
                      ))}

                      <div className="border-t-2 border-amber-500/20 pt-4 flex justify-between items-center">
                        <span className="font-serif text-gray-400 tracking-wider text-sm uppercase">Grand Total</span>
                        <span className="text-3xl font-black text-amber-500">₹{billing.grandTotal}</span>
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
              <div className="px-6 py-4 border-t border-white/10 bg-[#141414] flex justify-end gap-3 shrink-0">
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
                  onClick={onGenerateBill}
                  disabled={billing.orders.length === 0}
                  className="flex items-center gap-2 bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black px-5 py-2.5 rounded-xl shadow-[0_0_15px_rgba(245,158,11,0.2)] hover:shadow-[0_0_20px_rgba(245,158,11,0.35)] transition-all disabled:opacity-40 disabled:cursor-not-allowed uppercase tracking-wider text-xs cursor-pointer"
                >
                  <Receipt size={14} /> Generate Bill
                </motion.button>
              </div>
            )}
          </motion.div>
        </motion.div>
      </AnimatePresence>

      {/* Hidden print receipt area */}
      {billing && (
        <ThermalReceipt
          tableNumber={billing.tableLabel}
          orders={billing.orders}
          grandTotal={billing.grandTotal}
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
