const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcrypt');
const {
  instrumentDatabase,
  initTursoSync,
  flushTursoSync,
  getTursoStatus
} = require('./tursoSync');

const rawDbPath = (process.env.DB_PATH || '').trim();
const dbPath = rawDbPath
  ? (path.isAbsolute(rawDbPath) ? rawDbPath : path.resolve(__dirname, '..', rawDbPath))
  : path.join(__dirname, '..', 'data', 'restaurant.db');

// Ensure data directory exists
const dataDir = path.dirname(dbPath);
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const verboseLogger = process.env.NODE_ENV === 'production' && process.env.SQL_VERBOSE !== 'true'
  ? undefined
  : console.log;

const db = new Database(dbPath, verboseLogger ? { verbose: verboseLogger } : {});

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
    // Legacy schema parity for clean fresh-boot databases
    db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)');
    ensureColumn('tables', 'updated_at', "TEXT DEFAULT ''");
    ensureColumn('menu_items', 'is_archived', 'INTEGER DEFAULT 0');
    ensureColumn('orders', 'customer_name', 'TEXT');
    ensureColumn('order_items', 'variant_id', 'INTEGER REFERENCES menu_item_variants(id)');
    ensureColumn('kot', 'customer_name', "TEXT DEFAULT ''");
    ensureColumn('kot', 'customer_phone', "TEXT DEFAULT ''");
    ensureColumn('kot', 'customer_address', "TEXT DEFAULT ''");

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
    ensureColumn('menu_items', 'is_spicy', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn('menu_items', 'is_chef_special', 'INTEGER NOT NULL DEFAULT 0');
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

    // Sizes / Add-ons separation & Delivery Platform Pricing + Commission
    ensureColumn('menu_items', 'swiggy_price', 'REAL DEFAULT NULL');
    ensureColumn('menu_items', 'zomato_price', 'REAL DEFAULT NULL');
    ensureColumn('menu_item_variants', 'variant_type', "TEXT NOT NULL DEFAULT 'addon'");
    ensureColumn('menu_item_variants', 'swiggy_price', 'REAL DEFAULT NULL');
    ensureColumn('menu_item_variants', 'zomato_price', 'REAL DEFAULT NULL');
    ensureColumn('menu_item_variants', 'is_default', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn('menu_item_variants', 'size_prices', "TEXT DEFAULT '{}'");
    ensureColumn('orders', 'platform_commission_rate', 'REAL DEFAULT 0');
    ensureColumn('orders', 'platform_commission_amount', 'REAL DEFAULT 0');
    ensureColumn('orders', 'platform_net_payout', 'REAL DEFAULT 0');
    ensureColumn('orders', 'packaging_charge', 'REAL DEFAULT 0');
  } catch (err) {
    console.error('Column upgrade check error:', err);
  }
};

runMigrations();

const ensureDefaultSuperAdmin = () => {
  try {
    const existing = db.prepare("SELECT id FROM admins WHERE role = 'superadmin' LIMIT 1").get();
    if (!existing) {
      const email = (process.env.SUPER_ADMIN_EMAIL || 'superadmin@restro.com').trim().toLowerCase();
      const rawPassword = process.env.SUPER_ADMIN_PASSWORD || 'superadmin123';
      const hash = bcrypt.hashSync(rawPassword, 10);
      const emailTaken = db.prepare('SELECT id FROM admins WHERE LOWER(email) = LOWER(?)').get(email);
      if (emailTaken) {
        db.prepare("UPDATE admins SET role = 'superadmin', name = COALESCE(NULLIF(name, ''), 'Super Admin') WHERE id = ?").run(emailTaken.id);
      } else {
        db.prepare("INSERT INTO admins (email, password_hash, role, name) VALUES (?, ?, 'superadmin', 'Super Admin')").run(email, hash);
      }
      console.log(`Super Admin account ensured: ${email}`);
    }
  } catch (err) {
    console.error('Error ensuring default super admin:', err);
  }
};

ensureDefaultSuperAdmin();
instrumentDatabase(db);

let initPromise = null;
db.init = () => {
  if (!initPromise) {
    initPromise = initTursoSync(db);
  }
  return initPromise;
};
db.flushTursoSync = flushTursoSync;
db.getTursoStatus = getTursoStatus;
db.dbPath = dbPath;

module.exports = db;
