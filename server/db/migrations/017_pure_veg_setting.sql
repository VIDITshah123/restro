-- Migration 017: Pure Veg restaurant mode setting

INSERT OR IGNORE INTO restaurant_settings (key, value) VALUES
  ('pure_veg', 'false');
