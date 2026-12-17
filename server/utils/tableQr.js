const qrcode = require('qrcode');

/**
 * Resolves the canonical frontend base URL configured in server environment variables.
 */
const getConfiguredFrontendUrl = () => {
  const configured = (process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;

  const firstCors = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .find(Boolean);
  return firstCors || '';
};

/**
 * Resolves the frontend base URL used in table QR codes, preferring FRONTEND_URL
 * over request origin, CORS_ORIGINS, or Host header.
 */
const getMenuBaseUrl = (req) => {
  const configured = (process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;

  const origin = req ? (req.get('origin') || '').trim().replace(/\/+$/, '') : '';
  if (origin) return origin;

  const firstCors = getConfiguredFrontendUrl();
  if (firstCors) return firstCors;

  if (req) {
    const host = req.get('host') || 'localhost:5173';
    const protocol = req.protocol || 'http';
    return `${protocol}://${host}`;
  }
  return '';
};

/**
 * Regenerates stored table QR PNGs whenever the active frontend base URL changes
 * (or when an active table is missing a QR), persisting qr_base_url in settings.
 */
const ensureTableQrCodesForBaseUrl = async (db, baseUrl) => {
  const cleanBase = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!cleanBase) return 0;

  let storedBase = '';
  try {
    const row = db.prepare("SELECT value FROM restaurant_settings WHERE key = 'qr_base_url'").get();
    storedBase = (row?.value || '').trim().replace(/\/+$/, '');
  } catch {
    return 0;
  }

  const tables = db.prepare(
    "SELECT id, slug, qr_code_url FROM tables WHERE id NOT IN (9991, 9992) AND COALESCE(is_deleted, 0) = 0 AND table_number NOT IN ('Takeaway', 'Free Home Delivery')"
  ).all();

  const needsBulkRefresh = storedBase !== cleanBase;
  const targets = needsBulkRefresh
    ? tables
    : tables.filter((t) => !t.qr_code_url);

  if (targets.length === 0 && !needsBulkRefresh) return 0;

  const updates = [];
  for (const t of targets) {
    const slugOrId = t.slug || t.id;
    const qrDataUrl = await qrcode.toDataURL(`${cleanBase}/menu/${slugOrId}`);
    updates.push({ id: t.id, qrDataUrl });
  }

  db.transaction(() => {
    if (updates.length > 0) {
      const updStmt = db.prepare("UPDATE tables SET qr_code_url = ?, updated_at = datetime('now') WHERE id = ?");
      for (const u of updates) {
        updStmt.run(u.qrDataUrl, u.id);
      }
    }
    if (needsBulkRefresh) {
      db.prepare(`
        INSERT INTO restaurant_settings (key, value, updated_at)
        VALUES ('qr_base_url', ?, datetime('now'))
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
      `).run(cleanBase);
    }
  })();

  if (updates.length > 0) {
    console.log(`[QR Sync] Updated ${updates.length} table QR code(s) to ${cleanBase}`);
  }
  return updates.length;
};

module.exports = {
  getConfiguredFrontendUrl,
  getMenuBaseUrl,
  ensureTableQrCodesForBaseUrl
};
