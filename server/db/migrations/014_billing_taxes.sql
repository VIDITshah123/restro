-- Migration 014: Configurable Taxes & Billing Charges

INSERT OR IGNORE INTO restaurant_settings (key, value) VALUES
  ('billing_taxes_enabled', 'true'),
  ('billing_charges_config', '[{"id":"cgst","name":"CGST","type":"percent","rate":2.5,"enabled":true,"applyTo":"all"},{"id":"sgst","name":"SGST","type":"percent","rate":2.5,"enabled":true,"applyTo":"all"},{"id":"service_charge","name":"Service Charge","type":"fixed","rate":10,"enabled":true,"applyTo":"dine_in"}]'),
  ('gstin', '27AAAAA1111A1Z1');
