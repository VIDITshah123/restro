const FEATURE_KEY_MAP = {
  qrMenu: 'feature_qr_menu',
  kds: 'feature_kds',
  waiterPortal: 'feature_waiter_portal',
  staffRoster: 'feature_staff_roster',
  analyticsAi: 'feature_analytics_ai',
  shiftsZreport: 'feature_shifts_zreport',
  onlineDelivery: 'feature_online_delivery',
  receiptFunnel: 'feature_receipt_funnel',
  taxConfig: 'feature_tax_config',
  pureVegToggle: 'feature_pure_veg_toggle',
};

const LIMIT_KEY_MAP = {
  maxTables: 'limit_max_tables',
  maxKds: 'limit_max_kds',
  maxStaff: 'limit_max_staff',
  maxWaiters: 'limit_max_waiters',
  maxMenuItems: 'limit_max_menu_items',
};

const isPureVeg = (db) => {
  const row = db
    .prepare("SELECT value FROM restaurant_settings WHERE key = 'pure_veg'")
    .get();
  return String(row?.value || 'false').toLowerCase() === 'true';
};

const getNonVegDishCount = (db) => {
  const row = db
    .prepare('SELECT COUNT(*) as cnt FROM menu_items WHERE is_hidden = 0 AND is_veg = 0')
    .get();
  return row ? Number(row.cnt) || 0 : 0;
};

const parseOptionalLimit = (val) => {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
};

const getLicenseConfig = (db) => {
  const allKeys = [...Object.values(FEATURE_KEY_MAP), ...Object.values(LIMIT_KEY_MAP)];
  const ph = allKeys.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT key, value FROM restaurant_settings WHERE key IN (${ph})`)
    .all(...allKeys);
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));

  const features = {};
  for (const [prop, dbKey] of Object.entries(FEATURE_KEY_MAP)) {
    features[prop] = map[dbKey] === undefined ? true : String(map[dbKey]).toLowerCase() !== 'false';
  }

  const limits = {};
  for (const [prop, dbKey] of Object.entries(LIMIT_KEY_MAP)) {
    limits[prop] = parseOptionalLimit(map[dbKey]);
  }

  return { features, limits };
};

const getUsageCounts = (db) => {
  const tables = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM tables WHERE COALESCE(is_deleted, 0) = 0 AND id NOT IN (9991, 9992) AND table_number NOT IN ('Takeaway', 'Free Home Delivery')"
    )
    .get()?.cnt || 0;
  const kds = db.prepare('SELECT COUNT(*) as cnt FROM kds_stations').get()?.cnt || 0;
  const staff = db.prepare('SELECT COUNT(*) as cnt FROM staff').get()?.cnt || 0;
  const waiters = db.prepare('SELECT COUNT(*) as cnt FROM waiters').get()?.cnt || 0;
  const menuItems = db.prepare('SELECT COUNT(*) as cnt FROM menu_items WHERE is_hidden = 0').get()?.cnt || 0;
  const admins = db.prepare("SELECT COUNT(*) as cnt FROM admins WHERE role IN ('admin', 'manager')").get()?.cnt || 0;

  return { tables, kds, staff, waiters, menuItems, admins };
};

const checkQuota = (db, { limitField, usageField, label, extra = 1 }) => {
  const { limits } = getLicenseConfig(db);
  const limit = limits[limitField];
  if (limit === null || limit === undefined) {
    return { allowed: true, limit: null, current: null };
  }
  const usage = getUsageCounts(db);
  const current = Number(usage[usageField] || 0);
  if (current + extra > limit) {
    return {
      allowed: false,
      limit,
      current,
      message: `${label} limit reached (${current}/${limit}). Contact Super Admin to increase this limit.`
    };
  }
  return { allowed: true, limit, current };
};

const getCostPriceStatus = (db, { includeItems = false } = {}) => {
  const pureVeg = isPureVeg(db);
  const vegClause = pureVeg ? 'AND is_veg = 1' : '';

  const counts = db
    .prepare(
      `SELECT
         COUNT(*) as totalDishes,
         SUM(CASE WHEN cost_price IS NULL OR cost_price <= 0 THEN 1 ELSE 0 END) as pendingCount
       FROM menu_items
       WHERE is_hidden = 0 ${vegClause}`
    )
    .get();

  const totalDishes = Number(counts?.totalDishes || 0);
  const pendingCount = Number(counts?.pendingCount || 0);
  const reportsUnlocked = pendingCount === 0;

  let pendingItems = [];
  if (includeItems && pendingCount > 0) {
    pendingItems = db
      .prepare(
        `SELECT id, name, category, price, COALESCE(cost_price, 0) as cost_price, is_veg
         FROM menu_items
         WHERE is_hidden = 0 ${vegClause} AND (cost_price IS NULL OR cost_price <= 0)
         ORDER BY category ASC, name ASC`
      )
      .all();
  }

  return {
    reportsUnlocked,
    pendingCount,
    totalDishes,
    completedCount: Math.max(0, totalDishes - pendingCount),
    ...(includeItems ? { pendingItems } : {})
  };
};

module.exports = {
  FEATURE_KEY_MAP,
  LIMIT_KEY_MAP,
  isPureVeg,
  getNonVegDishCount,
  parseOptionalLimit,
  getLicenseConfig,
  getUsageCounts,
  checkQuota,
  getCostPriceStatus,
};
