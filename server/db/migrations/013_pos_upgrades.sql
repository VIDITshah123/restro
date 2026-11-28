-- Migration 013: POS Upgrades (Discounts, KOT Stations, Settings, Feedback Funnel, Shifts/Z-Report, Staff PINs)

-- Restaurant configurable settings (Review Funnel URL, Owner WhatsApp/Email, Brand Name)
CREATE TABLE IF NOT EXISTS restaurant_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO restaurant_settings (key, value) VALUES
  ('restaurant_name', 'Yummy Bites'),
  ('google_review_url', 'https://g.page/r/your-restaurant-review-link/review'),
  ('owner_whatsapp', ''),
  ('owner_email', ''),
  ('whatsapp_country_code', '91');

-- Digital Receipt & Google Review / Private Feedback Funnel log
CREATE TABLE IF NOT EXISTS receipt_feedback (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id     TEXT    NOT NULL,
  table_id       INTEGER,
  rating         INTEGER NOT NULL,
  comment        TEXT    DEFAULT '',
  customer_phone TEXT    DEFAULT '',
  routed_to      TEXT    NOT NULL, -- google_review | private_report
  report_id      INTEGER,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_receipt_feedback_session ON receipt_feedback(session_id);

-- Cash Register Shifts (Day-End Closing / Z-Report)
CREATE TABLE IF NOT EXISTS cash_shifts (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  opened_by           TEXT    NOT NULL,
  opened_at           TEXT    NOT NULL DEFAULT (datetime('now')),
  opening_float       REAL    NOT NULL DEFAULT 0,
  status              TEXT    NOT NULL DEFAULT 'open', -- open | closed
  closed_by           TEXT    DEFAULT '',
  closed_at           TEXT    DEFAULT NULL,
  cash_sales          REAL    DEFAULT 0,
  online_sales        REAL    DEFAULT 0,
  card_sales          REAL    DEFAULT 0,
  total_discounts     REAL    DEFAULT 0,
  total_payouts       REAL    DEFAULT 0,
  expected_cash       REAL    DEFAULT 0,
  actual_counted_cash REAL    DEFAULT 0,
  variance            REAL    DEFAULT 0,
  notes               TEXT    DEFAULT ''
);

-- Petty Cash Payouts / Drawer Movements within a Shift
CREATE TABLE IF NOT EXISTS cash_payouts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  shift_id    INTEGER NOT NULL REFERENCES cash_shifts(id) ON DELETE CASCADE,
  amount      REAL    NOT NULL,
  reason      TEXT    NOT NULL,
  recorded_by TEXT    NOT NULL,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_cash_shifts_status ON cash_shifts(status);
CREATE INDEX IF NOT EXISTS idx_cash_payouts_shift ON cash_payouts(shift_id);
