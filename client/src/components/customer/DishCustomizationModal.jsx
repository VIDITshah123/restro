import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Minus, Plus, Ruler, ChefHat } from 'lucide-react';
import {
  getDishSizes,
  getDishPreps,
  getDefaultDishPrep,
  getDishAddons,
  getDishTagOptions,
  getPrepUnitPrice,
  computeCustomizedUnitTotals,
  formatCustomizationNotes
} from '../../utils/menuCustomization';

const DishCustomizationModal = ({
  item,
  pureVeg = false,
  theme,
  onClose,
  onConfirm
}) => {
  const [selectedSize, setSelectedSize] = useState(null);
  const [selectedPrep, setSelectedPrep] = useState(null);
  const [selectedAddons, setSelectedAddons] = useState([]);
  const [vegType, setVegType] = useState('Regular');
  const [selectedExtraTags, setSelectedExtraTags] = useState([]);
  const [noMushroom, setNoMushroom] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [qty, setQty] = useState(1);

  useEffect(() => {
    if (!item) return;
    setSelectedSize(null);
    setSelectedPrep(getDefaultDishPrep(item));
    setSelectedAddons([]);
    setVegType('Regular');
    setSelectedExtraTags([]);
    setNoMushroom(false);
    setNoteText('');
    setQty(1);
  }, [item]);

  if (!item) return null;

  const s = theme?.styles || {};
  const sizes = getDishSizes(item);
  const preps = getDishPreps(item);
  const addons = getDishAddons(item);
  const sizeRequired = sizes.length > 0 && !selectedSize;
  const totals = computeCustomizedUnitTotals({
    item,
    selectedSize,
    selectedPrep,
    selectedAddons
  });

  const { hasPrepOptions, prepChoices, extraTags } = getDishTagOptions(item, pureVeg);

  const handleConfirm = () => {
    if (sizeRequired) return;
    const specialNotes = formatCustomizationNotes({
      selectedSize,
      selectedPrep,
      prepChoice: hasPrepOptions ? vegType : 'Regular',
      selectedExtraTags,
      noMushroom,
      selectedAddons,
      customNote: noteText
    });

    onConfirm({
      menuItemId: item.id,
      name: item.name,
      price: totals.unitPrice,
      cost_price: totals.unitCost,
      is_veg: item.is_veg,
      is_spicy: item.is_spicy ? 1 : 0,
      is_chef_special: item.is_chef_special ? 1 : 0,
      specialNotes,
      quantity: qty
    });
  };

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 bg-black/65 backdrop-blur-sm z-[130] flex items-end sm:items-center justify-center p-0 sm:p-4"
        onClick={onClose}
      >
        <motion.div
          initial={{ y: '100%', opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: '100%', opacity: 0 }}
          transition={{ type: 'spring', damping: 25, stiffness: 300 }}
          onClick={e => e.stopPropagation()}
          className={`w-full sm:w-[480px] sm:rounded-3xl rounded-t-3xl p-6 pb-8 shadow-[0_-10px_40px_rgba(0,0,0,0.6)] border flex flex-col max-h-[90vh] ${theme.modalBg}`}
          style={s.modalStyle}
        >
          <div className="flex justify-between items-start mb-5 shrink-0">
            <div>
              <h2 className="text-xl sm:text-2xl font-serif font-black tracking-wide flex items-center gap-2 flex-wrap">
                <span>{item.name}</span>
                {Boolean(item.is_spicy) && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-sans font-bold bg-red-500/15 border border-red-500/35 text-red-400">
                    🌶️ Spicy
                  </span>
                )}
                {Boolean(item.is_chef_special) && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-sans font-bold bg-amber-500/15 border border-amber-500/35 text-amber-400">
                    <ChefHat size={13} /> Chef&apos;s Special
                  </span>
                )}
              </h2>
              <p className={`text-sm font-semibold mt-0.5 ${theme.priceText}`} style={s.priceStyle}>
                {sizeRequired
                  ? 'Select a size to see price'
                  : (selectedSize ? `${selectedSize.name} · ₹${totals.basePrice}` : `₹${totals.basePrice}`)}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className={`rounded-full p-2 border cursor-pointer ${theme.secondaryCta}`}
              style={s.secondaryCtaStyle}
            >
              ✕
            </button>
          </div>

          <div className="space-y-5 overflow-y-auto pr-1 scrollbar-hide pb-4 flex-1">
            {sizes.length > 0 && (
              <div>
                <h3 className="font-serif font-bold tracking-wider mb-2.5 uppercase text-xs flex items-center gap-1.5 opacity-80">
                  <Ruler size={14} /> Choose Size
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {sizes.map((sz) => {
                    const isSelected = selectedSize?.id === sz.id;
                    return (
                      <button
                        key={sz.id}
                        type="button"
                        onClick={() => setSelectedSize(sz)}
                        className={`p-3 border rounded-xl text-left transition-all cursor-pointer ${isSelected ? theme.modalSelected : theme.modalSurface}`}
                        style={isSelected ? s.modalSelectedStyle : s.modalSurfaceStyle}
                      >
                        <div className="text-sm font-bold">{sz.name}</div>
                        <div className={`text-xs font-black mt-0.5 ${theme.priceText}`} style={s.priceStyle}>₹{sz.price}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {preps.length > 0 && (sizes.length === 0 || selectedSize) && (
              <div>
                <h3 className="font-serif font-bold tracking-wider mb-2.5 uppercase text-xs opacity-80">Preparation Preference</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {preps.map((pr) => {
                    const isSelected = selectedPrep?.id === pr.id;
                    const prepPrice = getPrepUnitPrice(pr, selectedSize);
                    return (
                      <button
                        key={pr.id}
                        type="button"
                        onClick={() => setSelectedPrep(pr)}
                        className={`p-3 border rounded-xl text-left transition-all cursor-pointer ${isSelected ? theme.modalSelected : theme.modalSurface}`}
                        style={isSelected ? s.modalSelectedStyle : s.modalSurfaceStyle}
                      >
                        <div className="text-xs sm:text-sm font-bold leading-snug">{pr.name}</div>
                        {prepPrice > 0 && (
                          <div className={`text-xs font-black mt-0.5 ${theme.priceText}`} style={s.priceStyle}>+₹{prepPrice}</div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {hasPrepOptions && (
              <div>
                <h3 className="font-serif font-bold tracking-wider mb-2.5 uppercase text-xs opacity-80">
                  {preps.length > 0 ? 'Dietary Style' : 'Preparation Preference'}
                </h3>
                <div className={`grid gap-2 ${prepChoices.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                  {prepChoices.map((opt) => {
                    const isSelected = vegType === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setVegType(opt)}
                        className={`py-2.5 px-3 border rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${isSelected ? theme.modalSelected : theme.modalSurface}`}
                        style={isSelected ? s.modalSelectedStyle : s.modalSurfaceStyle}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {extraTags.length > 0 && (
              <div>
                <h3 className="font-serif font-bold tracking-wider mb-2.5 uppercase text-xs opacity-80">Preferences &amp; Tags</h3>
                <div className="flex flex-wrap gap-2">
                  {extraTags.map((tag) => {
                    const active = selectedExtraTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setSelectedExtraTags(p => active ? p.filter(t => t !== tag) : [...p, tag])}
                        className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${active ? theme.modalSelected : theme.modalSurface}`}
                        style={active ? s.modalSelectedStyle : s.modalSurfaceStyle}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {addons.length > 0 && (
              <div>
                <h3 className="font-serif font-bold tracking-wider mb-2.5 uppercase text-xs opacity-80">Extra Add-ons</h3>
                <div className="space-y-2">
                  {addons.map(v => {
                    const isSelected = selectedAddons.some(sv => sv.id === v.id);
                    return (
                      <label
                        key={v.id}
                        className={`flex items-center justify-between p-3 border rounded-xl cursor-pointer transition-all ${isSelected ? theme.modalSelected : theme.modalSurface}`}
                        style={isSelected ? s.modalSelectedStyle : s.modalSurfaceStyle}
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => {
                              setSelectedAddons(prev => {
                                const exists = prev.some(sv => sv.id === v.id);
                                return exists ? prev.filter(sv => sv.id !== v.id) : [...prev, v];
                              });
                            }}
                            className="accent-amber-500 w-4 h-4 rounded"
                          />
                          <span className="text-sm font-medium">{v.name}</span>
                        </div>
                        {v.price !== 0 && (
                          <span className={`text-sm font-black ${theme.priceText}`} style={s.priceStyle}>
                            {v.price > 0 ? `+₹${v.price}` : `-₹${Math.abs(v.price)}`}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {item.name?.toLowerCase().includes('mushroom') && (
              <div>
                <label className={`flex items-center gap-3 cursor-pointer p-3 border rounded-xl transition-all ${theme.modalSurface}`} style={s.modalSurfaceStyle}>
                  <input type="checkbox" checked={noMushroom} onChange={(e) => setNoMushroom(e.target.checked)} className="accent-amber-500 w-4 h-4" />
                  <span className="text-sm font-medium">Without Mushroom</span>
                </label>
              </div>
            )}

            <div>
              <h3 className="font-serif font-bold tracking-wider mb-2 uppercase text-xs opacity-80">Special Note <span className="font-normal opacity-60">(Optional)</span></h3>
              <textarea
                rows="2"
                placeholder="Write any specific note here..."
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                className={`w-full border rounded-xl p-3 text-sm focus:outline-none transition-all ${theme.inputBg}`}
                style={s.inputStyle}
              ></textarea>
            </div>

            <div>
              <h3 className="font-serif font-bold tracking-wider mb-2 uppercase text-xs opacity-80">Quantity</h3>
              <div className={`flex items-center gap-4 rounded-2xl p-2 border w-fit ${theme.modalSurface}`} style={s.modalSurfaceStyle}>
                <button
                  type="button"
                  onClick={() => setQty(q => Math.max(1, q - 1))}
                  className={`p-2.5 rounded-xl transition-all ${theme.secondaryCta}`}
                  style={s.secondaryCtaStyle}
                  disabled={qty <= 1}
                >
                  <Minus size={18} />
                </button>
                <span className="font-black text-xl w-8 text-center">{qty}</span>
                <button
                  type="button"
                  onClick={() => setQty(q => q + 1)}
                  className={`p-2.5 rounded-xl transition-all ${theme.secondaryCta}`}
                  style={s.secondaryCtaStyle}
                >
                  <Plus size={18} />
                </button>
              </div>
            </div>
          </div>

          <div className="pt-4 mt-2 shrink-0 border-t border-current/10">
            <motion.button
              whileTap={sizeRequired ? undefined : { scale: 0.98 }}
              disabled={sizeRequired}
              onClick={handleConfirm}
              className={`w-full font-black py-4 rounded-2xl transition-all flex justify-between items-center px-6 text-base sm:text-lg tracking-wide uppercase ${
                sizeRequired ? 'opacity-50 cursor-not-allowed border' : `cursor-pointer ${theme.primaryCta}`
              }`}
              style={sizeRequired ? s.secondaryCtaStyle : s.primaryCtaStyle}
            >
              <span>{sizeRequired ? 'Select a Size' : 'Add to Cart'}</span>
              {!sizeRequired && <span>₹{(totals.unitPrice * qty).toFixed(0)}</span>}
            </motion.button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default DishCustomizationModal;
