import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../../api';
import { motion } from 'framer-motion';
import { Receipt, Star, CheckCircle2, ExternalLink, MessageSquareWarning, Loader2 } from 'lucide-react';
import { toISTFull } from '../../lib/utils';

const ReceiptFunnelPage = () => {
  const { sessionId } = useParams();
  const [receipt, setReceipt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedbackResult, setFeedbackResult] = useState(null);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await api.get(`/public/receipt/${sessionId}`);
        setReceipt(res.data.data);
        if (res.data.data?.existingFeedback) {
          setFeedbackResult({
            rating: res.data.data.existingFeedback.rating,
            routedTo: res.data.data.existingFeedback.routed_to,
            googleReviewUrl: res.data.data.googleReviewUrl
          });
        }
      } catch (err) {
        setError(err.response?.data?.message || 'Receipt not found or expired.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [sessionId]);

  const handleSubmitRating = async (chosenRating, extraComment = '') => {
    setSubmitting(true);
    try {
      const res = await api.post(`/public/receipt/${sessionId}/feedback`, {
        rating: chosenRating,
        comment: extraComment
      });
      setFeedbackResult(res.data.data);
    } catch (err) {
      alert(err.response?.data?.message || 'Could not submit feedback.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStarClick = (star) => {
    setRating(star);
    if (star >= 4) {
      handleSubmitRating(star, '');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-gray-200 flex items-center justify-center">
        <Loader2 size={32} className="text-amber-500 animate-spin" />
      </div>
    );
  }

  if (error || !receipt) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-gray-200 flex items-center justify-center p-6">
        <div className="bg-[#121212] border border-white/10 rounded-2xl p-8 max-w-md w-full text-center">
          <Receipt size={40} className="text-gray-600 mx-auto mb-3" />
          <h2 className="text-lg font-serif font-bold text-white mb-1">Receipt Unavailable</h2>
          <p className="text-sm text-gray-400">{error}</p>
        </div>
      </div>
    );
  }

  const allItems = receipt.orders.flatMap(o => o.items || []);

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-gray-200 py-8 px-4">
      <div className="max-w-lg mx-auto space-y-6">
        {/* Restaurant Digital Invoice Card */}
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-[#111111] border border-amber-500/20 rounded-3xl overflow-hidden shadow-2xl"
        >
          <div className="bg-gradient-to-r from-amber-600/20 to-amber-500/10 px-6 py-5 border-b border-amber-500/20 text-center">
            <h1 className="text-2xl font-serif font-black bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-600 bg-clip-text text-transparent">
              {receipt.restaurantName || 'Yummy Bites'}
            </h1>
            <p className="text-xs text-amber-400/80 uppercase tracking-widest font-bold mt-1">
              Digital Tax Invoice · {receipt.tableNumber}
            </p>
            <p className="text-[11px] text-gray-500 mt-1">{toISTFull(receipt.placedAt)}</p>
          </div>

          <div className="p-6 space-y-4">
            <div className="flex justify-between text-xs text-gray-400 bg-white/[0.03] border border-white/5 rounded-xl px-4 py-2.5">
              <span>Session: <strong className="text-gray-200 font-mono">{receipt.sessionId}</strong></span>
              <span>Paid via <strong className="text-amber-400 uppercase">{receipt.paymentMethod}</strong></span>
            </div>

            <div className="divide-y divide-white/5">
              {allItems.map((it, idx) => (
                <div key={idx} className="py-2.5 flex justify-between items-start text-sm">
                  <div className="flex-1 pr-3">
                    <p className="text-gray-200 font-medium">
                      <span className="text-amber-500 font-bold mr-1.5">{it.quantity}×</span>
                      {it.name}
                      {it.is_complimentary ? (
                        <span className="ml-2 text-[10px] bg-purple-500/20 text-purple-300 px-1.5 py-0.5 rounded font-bold uppercase">
                          Complimentary
                        </span>
                      ) : null}
                    </p>
                    {it.special_notes && (
                      <p className="text-[11px] text-gray-500 italic mt-0.5">{it.special_notes}</p>
                    )}
                  </div>
                  <span className="font-bold text-gray-200">
                    {it.is_complimentary ? '₹0' : `₹${(it.price * it.quantity).toFixed(2)}`}
                  </span>
                </div>
              ))}
            </div>

            <div className="border-t border-white/10 pt-3 space-y-1.5 text-xs">
              <div className="flex justify-between text-gray-400">
                <span>Subtotal</span>
                <span>₹{receipt.subtotal.toFixed(2)}</span>
              </div>
              {receipt.totalDiscount > 0 && (
                <div className="flex justify-between text-green-400 font-bold">
                  <span>Discount Applied</span>
                  <span>-₹{receipt.totalDiscount.toFixed(2)}</span>
                </div>
              )}
              {Array.isArray(receipt.taxBreakdown) && receipt.taxBreakdown.map((t, idx) => (
                <div key={idx} className="flex justify-between text-gray-400">
                  <span>{t.name}{t.type === 'percent' ? ` (${t.rate}%)` : ''}</span>
                  <span>+₹{Number(t.amount).toFixed(2)}</span>
                </div>
              ))}
              <div className="flex justify-between items-center pt-2 border-t border-white/10 text-base font-black">
                <span className="text-gray-200 font-serif">Total Paid</span>
                <span className="text-2xl text-amber-400">₹{receipt.grandTotal.toFixed(2)}</span>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Smart Review & Private Feedback Funnel Card */}
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="bg-[#111111] border border-white/10 rounded-3xl p-6 shadow-xl"
        >
          {feedbackResult ? (
            feedbackResult.routedTo === 'google_review' ? (
              <div className="text-center space-y-4">
                <div className="w-12 h-12 rounded-full bg-green-500/15 border border-green-500/30 flex items-center justify-center mx-auto">
                  <CheckCircle2 size={24} className="text-green-400" />
                </div>
                <div>
                  <h2 className="text-lg font-serif font-black text-white">Thank You for the {feedbackResult.rating}★ Rating!</h2>
                  <p className="text-xs text-gray-400 mt-1">
                    Your love keeps our kitchen going. Mind sharing your experience on Google Maps? It takes 10 seconds!
                  </p>
                </div>
                {feedbackResult.googleReviewUrl ? (
                  <a
                    href={feedbackResult.googleReviewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full py-3.5 px-5 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(245,158,11,0.3)]"
                  >
                    <ExternalLink size={15} /> Leave a Google Maps Review
                  </a>
                ) : (
                  <p className="text-xs text-amber-400">Thank you for visiting {receipt.restaurantName}!</p>
                )}
              </div>
            ) : (
              <div className="text-center space-y-3">
                <div className="w-12 h-12 rounded-full bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto">
                  <MessageSquareWarning size={24} className="text-amber-400" />
                </div>
                <h2 className="text-lg font-serif font-black text-white">We Appreciate Your Honest Feedback</h2>
                <p className="text-xs text-gray-400 leading-relaxed">
                  Your feedback has been routed directly to our Restaurant Manager so we can make this right immediately.
                </p>
              </div>
            )
          ) : (
            <div className="space-y-4 text-center">
              <h2 className="text-lg font-serif font-black text-white">How was your experience today?</h2>
              <p className="text-xs text-gray-400">Tap a star below to rate your food & service</p>

              <div className="flex justify-center gap-2 py-2">
                {[1, 2, 3, 4, 5].map(star => {
                  const active = (hoverRating || rating) >= star;
                  return (
                    <button
                      key={star}
                      type="button"
                      disabled={submitting}
                      onMouseEnter={() => setHoverRating(star)}
                      onMouseLeave={() => setHoverRating(0)}
                      onClick={() => handleStarClick(star)}
                      className="p-2 transition-transform hover:scale-110 cursor-pointer"
                      aria-label={`Rate ${star} stars`}
                    >
                      <Star
                        size={34}
                        className={active ? 'text-amber-400 fill-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.5)]' : 'text-gray-700'}
                      />
                    </button>
                  );
                })}
              </div>

              {rating > 0 && rating <= 3 && (
                <div className="space-y-3 text-left pt-2 border-t border-white/5">
                  <label className="text-xs font-bold text-amber-400 block">
                    We&apos;re sorry we fell short ({rating}★). Tell the owner what went wrong:
                  </label>
                  <textarea
                    rows={3}
                    value={comment}
                    onChange={e => setComment(e.target.value)}
                    placeholder="Food taste, delay, billing, service..."
                    className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-3 text-sm text-gray-200 outline-none focus:border-amber-500/50"
                  />
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleSubmitRating(rating, comment)}
                    className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 text-black font-black text-xs uppercase tracking-wider cursor-pointer disabled:opacity-50"
                  >
                    {submitting ? 'Submitting...' : 'Send Feedback Privately to Management'}
                  </button>
                </div>
              )}
            </div>
          )}
        </motion.div>
      </div>
    </div>
  );
};

export default ReceiptFunnelPage;
