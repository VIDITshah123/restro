const db = require('../db');

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const parseClosingTime = (rawTime) => {
  const match = String(rawTime || '04:00').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return { hour: 4, minute: 0 };
  const hour = Math.min(23, Math.max(0, parseInt(match[1], 10)));
  const minute = Math.min(59, Math.max(0, parseInt(match[2], 10)));
  return { hour, minute };
};

const getBusinessCycleStartUtc = (targetDb = db) => {
  const rows = targetDb.prepare(
    "SELECT key, value FROM restaurant_settings WHERE key IN ('store_closing_time', 'business_cycle_started_at')"
  ).all();
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const { hour, minute } = parseClosingTime(map.store_closing_time);

  const now = new Date();
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);

  const curMinutes = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();
  const boundaryMinutes = hour * 60 + minute;

  const boundaryIst = new Date(istNow.getTime());
  if (curMinutes < boundaryMinutes) {
    boundaryIst.setUTCDate(boundaryIst.getUTCDate() - 1);
  }
  boundaryIst.setUTCHours(hour, minute, 0, 0);

  const scheduledStartUtcMs = boundaryIst.getTime() - IST_OFFSET_MS;
  let effectiveMs = scheduledStartUtcMs;

  if (map.business_cycle_started_at) {
    const manualStr = String(map.business_cycle_started_at).trim();
    const manualUtcMs = Date.parse(manualStr.includes('T') ? manualStr : `${manualStr.replace(' ', 'T')}Z`);
    if (Number.isFinite(manualUtcMs) && manualUtcMs > effectiveMs) {
      effectiveMs = manualUtcMs;
    }
  }

  return new Date(effectiveMs).toISOString().replace('T', ' ').substring(0, 19);
};

function generateKotNumber() {
  const startString = getBusinessCycleStartUtc(db);

  const row = db.prepare(`
    SELECT COUNT(*) as count FROM kot WHERE generated_at >= ?
  `).get(startString);

  const seq = String((row?.count || 0) + 1).padStart(3, '0');
  return `KOT-${seq}`;
}

module.exports = { generateKotNumber, getBusinessCycleStartUtc, parseClosingTime };
