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

module.exports = {
  isPureVeg,
  getNonVegDishCount,
};
