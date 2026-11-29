-- Migration 015: Staff Roster Shifts, Advances/Bonuses/Deductions & Payroll Settlement

CREATE TABLE IF NOT EXISTS staff_adjustments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_id    INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  month       TEXT    NOT NULL, -- YYYY-MM
  date        TEXT    NOT NULL, -- YYYY-MM-DD
  type        TEXT    NOT NULL, -- advance | deduction | bonus
  amount      REAL    NOT NULL DEFAULT 0,
  reason      TEXT    DEFAULT '',
  recorded_by TEXT    DEFAULT '',
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS staff_payroll_payouts (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_id       INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  month          TEXT    NOT NULL, -- YYYY-MM
  gross_earned   REAL    NOT NULL DEFAULT 0,
  overtime_pay   REAL    NOT NULL DEFAULT 0,
  bonuses        REAL    NOT NULL DEFAULT 0,
  advances       REAL    NOT NULL DEFAULT 0,
  deductions     REAL    NOT NULL DEFAULT 0,
  net_paid       REAL    NOT NULL DEFAULT 0,
  payment_method TEXT    NOT NULL DEFAULT 'Cash',
  reference_note TEXT    DEFAULT '',
  paid_by        TEXT    DEFAULT '',
  paid_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE(staff_id, month)
);

CREATE INDEX IF NOT EXISTS idx_staff_adj_staff_month ON staff_adjustments(staff_id, month);
CREATE INDEX IF NOT EXISTS idx_staff_payout_month ON staff_payroll_payouts(month);
