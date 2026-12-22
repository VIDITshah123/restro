export const MENU_THEMES = {
  midnight_gold: {
    id: 'midnight_gold',
    name: 'Midnight Gold',
    tagline: 'Dark luxury obsidian & warm gold',
    isDark: true,
    swatches: ['#0d0d0d', '#181818', '#f59e0b'],
    pageBg: 'bg-[#0d0d0d] text-gray-200 selection:bg-amber-900 selection:text-amber-100',
    headerBg: 'bg-[#0d0d0d]/85 border-white/5',
    brandTitle: 'bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-600 bg-clip-text text-transparent',
    subAccentText: 'text-amber-400/80',
    dotAccent: 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]',
    inputBg: 'bg-white/5 border-white/10 text-gray-200 placeholder:text-gray-500 focus:border-amber-500/50 focus:ring-amber-500/50',
    pillActive: 'bg-gradient-to-r from-amber-600 to-amber-500 text-black shadow-[0_0_15px_rgba(245,158,11,0.3)] border-transparent',
    pillIdle: 'bg-white/5 text-gray-400 border-white/10 hover:border-white/30 hover:text-gray-200',
    toggleWrap: 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/10',
    sectionTitle: 'text-gray-100',
    sectionLine: 'from-white/20',
    cardBg: 'bg-[#151515]/95 border-white/10 hover:border-amber-500/35 shadow-xl',
    cardText: 'text-gray-100',
    cardMuted: 'text-gray-400',
    priceText: 'text-amber-400',
    tagPill: 'bg-white/5 text-gray-300 border-white/10',
    addBtn: 'bg-gradient-to-b from-[#252525] to-[#141414] text-amber-400 border-amber-500/35 hover:border-amber-400 hover:bg-amber-500 hover:text-black',
    soldOutBtn: 'bg-[#1a1a1a] text-gray-500 border-gray-800',
    recCardBg: 'bg-gradient-to-br from-amber-500/15 to-orange-500/5 border-amber-500/25',
    recTitle: 'text-gray-100',
    recPrice: 'text-amber-400',
    recBtn: 'bg-amber-500 text-black hover:bg-amber-400',
    modalBg: 'bg-[#0f0f0f] text-gray-200 border-white/10',
    modalSurface: 'bg-white/5 border-white/10 hover:border-white/20',
    modalSelected: 'border-amber-500 bg-amber-500/10 text-amber-300',
    primaryCta: 'bg-gradient-to-r from-amber-600 to-amber-500 text-black shadow-[0_0_20px_rgba(245,158,11,0.25)]',
    secondaryCta: 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/10',
    cartBarBg: 'bg-[#0f0f0f]/95 border-amber-500/30 text-gray-100',
    cartBadge: 'bg-amber-500/15 text-amber-400',
    billBtnActive: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
    billBtnIdle: 'bg-white/5 border-white/10 text-gray-300'
  },

  ivory_bistro: {
    id: 'ivory_bistro',
    name: 'Ivory Bistro',
    tagline: 'Warm cream café daylight editorial style',
    isDark: false,
    swatches: ['#faf7f2', '#ffffff', '#c2410c'],
    pageBg: 'bg-[#faf7f2] text-[#231d1a] selection:bg-orange-200 selection:text-orange-950',
    headerBg: 'bg-[#faf7f2]/90 border-[#e7dfd3]',
    brandTitle: 'text-[#231d1a]',
    subAccentText: 'text-[#9a3412]',
    dotAccent: 'bg-[#c2410c]',
    inputBg: 'bg-white border-[#e2d8c9] text-[#231d1a] placeholder:text-[#8c7f73] focus:border-[#c2410c] focus:ring-[#c2410c]/30 shadow-xs',
    pillActive: 'bg-[#231d1a] text-[#faf7f2] border-[#231d1a] shadow-sm',
    pillIdle: 'bg-white text-[#5c5047] border-[#e2d8c9] hover:border-[#231d1a]/40 hover:text-[#231d1a]',
    toggleWrap: 'bg-white border-[#e2d8c9] text-[#3f352e] hover:bg-[#f3ede3]',
    sectionTitle: 'text-[#231d1a]',
    sectionLine: 'from-[#d6cbbd]',
    cardBg: 'bg-white border-[#eae2d6] hover:border-[#c2410c]/40 shadow-sm hover:shadow-md',
    cardText: 'text-[#1e1815]',
    cardMuted: 'text-[#6e6258]',
    priceText: 'text-[#b45309]',
    tagPill: 'bg-[#f6f1e8] text-[#5c5047] border-[#e7dfd3]',
    addBtn: 'bg-[#fff7ed] text-[#c2410c] border-[#fed7aa] hover:bg-[#c2410c] hover:text-white hover:border-[#c2410c]',
    soldOutBtn: 'bg-stone-100 text-stone-400 border-stone-200',
    recCardBg: 'bg-gradient-to-br from-amber-50 to-orange-50 border-amber-200/80',
    recTitle: 'text-[#1e1815]',
    recPrice: 'text-[#b45309]',
    recBtn: 'bg-[#231d1a] text-white hover:bg-[#3f352e]',
    modalBg: 'bg-[#fffdf9] text-[#231d1a] border-[#e2d8c9]',
    modalSurface: 'bg-[#faf6ef] border-[#e7dfd3] hover:border-[#c9bba8]',
    modalSelected: 'border-[#c2410c] bg-orange-50 text-[#9a3412]',
    primaryCta: 'bg-[#c2410c] hover:bg-[#9a3412] text-white shadow-md',
    secondaryCta: 'bg-[#f3ede3] border-[#e2d8c9] text-[#3f352e] hover:bg-[#e7dfd3]',
    cartBarBg: 'bg-[#231d1a] border-[#443831] text-white',
    cartBadge: 'bg-amber-400/20 text-amber-300',
    billBtnActive: 'bg-orange-100 border-orange-300 text-[#9a3412]',
    billBtnIdle: 'bg-white border-[#e2d8c9] text-[#4a3f37]'
  },

  botanical_fresh: {
    id: 'botanical_fresh',
    name: 'Botanical Fresh',
    tagline: 'Crisp modern white & emerald kitchen feel',
    isDark: false,
    swatches: ['#f3f7f4', '#ffffff', '#059669'],
    pageBg: 'bg-[#f3f7f4] text-[#0f2419] selection:bg-emerald-200 selection:text-emerald-950',
    headerBg: 'bg-white/90 border-emerald-950/10',
    brandTitle: 'text-[#064e3b]',
    subAccentText: 'text-emerald-700',
    dotAccent: 'bg-emerald-500',
    inputBg: 'bg-white border-emerald-900/15 text-[#0f2419] placeholder:text-slate-400 focus:border-emerald-500 focus:ring-emerald-500/30 shadow-xs',
    pillActive: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
    pillIdle: 'bg-white text-slate-600 border-emerald-950/10 hover:border-emerald-500/40 hover:text-emerald-900',
    toggleWrap: 'bg-white border-emerald-950/10 text-slate-700 hover:bg-emerald-50',
    sectionTitle: 'text-[#064e3b]',
    sectionLine: 'from-emerald-900/15',
    cardBg: 'bg-white border-emerald-950/10 hover:border-emerald-500/40 shadow-sm hover:shadow-md',
    cardText: 'text-slate-900',
    cardMuted: 'text-slate-500',
    priceText: 'text-emerald-700',
    tagPill: 'bg-emerald-50 text-emerald-800 border-emerald-200/70',
    addBtn: 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-600 hover:text-white hover:border-emerald-600',
    soldOutBtn: 'bg-slate-100 text-slate-400 border-slate-200',
    recCardBg: 'bg-gradient-to-br from-emerald-50 to-teal-50 border-emerald-200',
    recTitle: 'text-slate-900',
    recPrice: 'text-emerald-700',
    recBtn: 'bg-emerald-600 text-white hover:bg-emerald-700',
    modalBg: 'bg-white text-slate-900 border-emerald-950/10',
    modalSurface: 'bg-slate-50 border-slate-200 hover:border-emerald-300',
    modalSelected: 'border-emerald-600 bg-emerald-50 text-emerald-900',
    primaryCta: 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-md',
    secondaryCta: 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200',
    cartBarBg: 'bg-[#064e3b] border-emerald-700 text-white',
    cartBadge: 'bg-emerald-400/20 text-emerald-200',
    billBtnActive: 'bg-emerald-100 border-emerald-300 text-emerald-800',
    billBtnIdle: 'bg-white border-slate-200 text-slate-700'
  }
};

export const MENU_THEME_LIST = Object.values(MENU_THEMES);

export const normalizeHex = (val, fallback = '#0d0d0d') => {
  const s = String(val || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
  }
  return fallback;
};

const hexToRgb = (hex) => {
  const h = normalizeHex(hex).slice(1);
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16)
  };
};

export const isLightColor = (hex) => {
  const { r, g, b } = hexToRgb(hex);
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance > 0.54;
};

export const hexToRgba = (hex, alpha = 1) => {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

export const buildCustomThemeObject = (customTheme) => {
  const bg = normalizeHex(customTheme?.bgColor, '#0d0d0d');
  const card = normalizeHex(customTheme?.cardColor, '#181818');
  const accent = normalizeHex(customTheme?.accentColor, '#f59e0b');

  const bgLight = isLightColor(bg);
  const cardLight = isLightColor(card);
  const accentLight = isLightColor(accent);

  const pageText = bgLight ? '#18181b' : '#f4f4f5';
  const pageMuted = bgLight ? '#52525b' : '#a1a1aa';
  const pageBorder = bgLight ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.12)';
  const cardText = cardLight ? '#18181b' : '#f4f4f5';
  const cardMuted = cardLight ? '#52525b' : '#a1a1aa';
  const cardBorder = cardLight ? 'rgba(0,0,0,0.09)' : 'rgba(255,255,255,0.10)';
  const accentContrast = accentLight ? '#111827' : '#ffffff';

  return {
    id: customTheme.id,
    name: customTheme.name || 'Custom Theme',
    tagline: 'Custom 3-color store theme',
    isCustom: true,
    isDark: !bgLight,
    swatches: [bg, card, accent],
    bgColor: bg,
    cardColor: card,
    accentColor: accent,
    pageBg: bgLight ? 'bg-white text-zinc-900' : 'bg-zinc-950 text-zinc-100',
    headerBg: 'backdrop-blur-xl',
    brandTitle: '',
    subAccentText: '',
    dotAccent: '',
    inputBg: 'shadow-xs',
    pillActive: 'shadow-sm',
    pillIdle: '',
    toggleWrap: '',
    sectionTitle: '',
    sectionLine: bgLight ? 'from-black/15' : 'from-white/20',
    cardBg: 'shadow-sm hover:shadow-md',
    cardText: '',
    cardMuted: '',
    priceText: '',
    tagPill: '',
    addBtn: 'hover:opacity-90',
    soldOutBtn: cardLight ? 'bg-stone-100 text-stone-400 border-stone-200' : 'bg-zinc-900 text-zinc-500 border-zinc-800',
    recCardBg: 'shadow-sm',
    recTitle: '',
    recPrice: '',
    recBtn: 'hover:opacity-90',
    modalBg: '',
    modalSurface: '',
    modalSelected: '',
    primaryCta: 'hover:opacity-95 shadow-md',
    secondaryCta: '',
    cartBarBg: 'shadow-2xl',
    cartBadge: '',
    billBtnActive: '',
    billBtnIdle: '',
    styles: {
      pageStyle: { backgroundColor: bg, color: pageText },
      headerStyle: { backgroundColor: hexToRgba(bg, 0.9), borderColor: pageBorder, color: pageText },
      brandStyle: { color: accent },
      subAccentStyle: { color: pageMuted },
      dotStyle: { backgroundColor: accent },
      inputStyle: { backgroundColor: card, borderColor: pageBorder, color: cardText },
      pillActiveStyle: { backgroundColor: accent, color: accentContrast, borderColor: accent },
      pillIdleStyle: { backgroundColor: card, color: cardMuted, borderColor: cardBorder },
      toggleStyle: { backgroundColor: card, borderColor: cardBorder, color: cardText },
      sectionTitleStyle: { color: pageText },
      cardStyle: { backgroundColor: card, borderColor: hexToRgba(accent, 0.22), color: cardText },
      cardTextStyle: { color: cardText },
      cardMutedStyle: { color: cardMuted },
      priceStyle: { color: accent },
      tagPillStyle: { backgroundColor: hexToRgba(accent, 0.12), borderColor: hexToRgba(accent, 0.35), color: accent },
      addBtnStyle: { backgroundColor: hexToRgba(accent, 0.14), borderColor: hexToRgba(accent, 0.45), color: accent },
      recCardStyle: { backgroundColor: card, borderColor: hexToRgba(accent, 0.3), color: cardText },
      recBtnStyle: { backgroundColor: accent, color: accentContrast },
      modalStyle: { backgroundColor: card, borderColor: cardBorder, color: cardText },
      modalSurfaceStyle: { backgroundColor: bg, borderColor: pageBorder, color: pageText },
      modalSelectedStyle: { backgroundColor: hexToRgba(accent, 0.14), borderColor: accent, color: cardText },
      primaryCtaStyle: { backgroundColor: accent, color: accentContrast },
      secondaryCtaStyle: { backgroundColor: hexToRgba(cardText, 0.08), borderColor: cardBorder, color: cardText },
      cartBarStyle: { backgroundColor: card, borderColor: hexToRgba(accent, 0.45), color: cardText },
      cartBadgeStyle: { backgroundColor: hexToRgba(accent, 0.18), color: accent },
      billBtnActiveStyle: { backgroundColor: hexToRgba(accent, 0.16), borderColor: hexToRgba(accent, 0.5), color: accent },
      billBtnIdleStyle: { backgroundColor: card, borderColor: cardBorder, color: cardText }
    }
  };
};

export const getMenuTheme = (themeKey, customThemes = [], presetOverrides = {}) => {
  if (presetOverrides && presetOverrides[themeKey] && MENU_THEMES[themeKey] && themeKey !== 'midnight_gold') {
    const basePreset = MENU_THEMES[themeKey];
    const ov = presetOverrides[themeKey];
    return buildCustomThemeObject({
      id: themeKey,
      name: ov.name || basePreset.name,
      bgColor: ov.bgColor || basePreset.swatches[0],
      cardColor: ov.cardColor || basePreset.swatches[1],
      accentColor: ov.accentColor || basePreset.swatches[2]
    });
  }
  if (MENU_THEMES[themeKey]) {
    return { ...MENU_THEMES[themeKey], isCustom: false, styles: {} };
  }
  const foundCustom = (customThemes || []).find((t) => t.id === themeKey);
  if (foundCustom) {
    return buildCustomThemeObject(foundCustom);
  }
  return { ...MENU_THEMES.midnight_gold, isCustom: false, styles: {} };
};
