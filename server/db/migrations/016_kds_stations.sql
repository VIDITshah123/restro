-- Migration 016: Multi-KDS Displays with PIN Auth & Dish Routing

CREATE TABLE IF NOT EXISTS kds_stations (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT    NOT NULL UNIQUE,
  slug           TEXT    NOT NULL UNIQUE,
  description    TEXT    DEFAULT '',
  pin_hash       TEXT    NOT NULL,
  color          TEXT    DEFAULT 'amber',
  is_active      INTEGER NOT NULL DEFAULT 1,
  pin_updated_at TEXT    NOT NULL DEFAULT (datetime('now')),
  created_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_kds_stations_slug ON kds_stations(slug);
