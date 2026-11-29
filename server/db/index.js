const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const dbPath = path.join(__dirname, '..', 'data', 'restaurant.db');

// Ensure data directory exists
const dataDir = path.dirname(dbPath);
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = new Database(dbPath, { verbose: console.log });

// Enable WAL mode for concurrent access and foreign keys
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const ensureColumn = (table, column, definition) => {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
};

// Simple migration runner
const runMigrations = () => {
  const migrationsDir = path.join(__dirname, 'migrations');
  const files = fs.readdirSync(migrationsDir).sort();

  for (const file of files) {
    if (file.endsWith('.sql')) {
      try {
        const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
        db.exec(sql);
        console.log(`Executed migration: ${file}`);
      } catch (err) {
        if (!err.message.includes('duplicate column name')) {
          console.error(`Migration error in ${file}:`, err);
        }
      }
    }
  }

  // Idempotent column guarantees for upgrade features
  try {
    // Discounts & Complimentary controls
    ensureColumn('orders', 'subtotal_amount', 'REAL DEFAULT 0');
    ensureColumn('orders', 'discount_type', "TEXT DEFAULT 'none'");
    ensureColumn('orders', 'discount_value', 'REAL DEFAULT 0');
    ensureColumn('orders', 'discount_amount', 'REAL DEFAULT 0');
    ensureColumn('orders', 'discount_reason', "TEXT DEFAULT ''");
    ensureColumn('orders', 'discount_approved_by', "TEXT DEFAULT ''");
    ensureColumn('orders', 'coupon_code', "TEXT DEFAULT ''");
    ensureColumn('orders', 'tax_amount', 'REAL DEFAULT 0');
    ensureColumn('orders', 'tax_breakdown', "TEXT DEFAULT '[]'");

    ensureColumn('order_items', 'is_complimentary', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn('order_items', 'comp_reason', "TEXT DEFAULT ''");
    ensureColumn('order_items', 'comp_approved_by', "TEXT DEFAULT ''");
    ensureColumn('order_items', 'original_price', 'REAL');

    // Station-Based KOT Routing
    ensureColumn('categories', 'station', "TEXT NOT NULL DEFAULT 'Main Kitchen'");
    ensureColumn('menu_items', 'station', "TEXT DEFAULT ''");
    ensureColumn('kot', 'station', "TEXT NOT NULL DEFAULT 'Main Kitchen'");

    // Role-Based 4-Digit PIN Quick-Switch
    ensureColumn('admins', 'pin_hash', "TEXT DEFAULT ''");
    ensureColumn('admins', 'name', "TEXT DEFAULT 'Admin'");
    ensureColumn('waiters', 'pin_hash', "TEXT DEFAULT ''");

    // Staff Roster & Payroll Enhancements
    ensureColumn('staff', 'default_shift', "TEXT DEFAULT 'Full Day'");
    ensureColumn('staff', 'shift_timing', "TEXT DEFAULT '10:00 AM - 10:00 PM'");
    ensureColumn('staff', 'weekly_off', "TEXT DEFAULT 'None'");
    ensureColumn('staff_attendance', 'shift_label', "TEXT DEFAULT ''");
  } catch (err) {
    console.error('Column upgrade check error:', err);
  }
};

runMigrations();

module.exports = db;
