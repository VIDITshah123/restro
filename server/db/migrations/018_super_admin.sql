-- Migration 018: Super Admin license quotas & feature toggles

INSERT OR IGNORE INTO restaurant_settings (key, value) VALUES
  ('limit_max_tables', ''),
  ('limit_max_kds', ''),
  ('limit_max_staff', ''),
  ('limit_max_waiters', ''),
  ('limit_max_menu_items', ''),
  ('feature_qr_menu', 'true'),
  ('feature_kds', 'true'),
  ('feature_waiter_portal', 'true'),
  ('feature_staff_roster', 'true'),
  ('feature_analytics_ai', 'true'),
  ('feature_shifts_zreport', 'true'),
  ('feature_online_delivery', 'true'),
  ('feature_receipt_funnel', 'true'),
  ('feature_tax_config', 'true'),
  ('feature_pure_veg_toggle', 'true');
