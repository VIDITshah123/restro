const { createClient } = require('@libsql/client/http');
const bcrypt = require('bcrypt');
const { getConfiguredFrontendUrl, ensureTableQrCodesForBaseUrl } = require('../utils/tableQr');

const txStack = [];
let isHydrating = false;
let writeQueue = Promise.resolve();
let pendingWrites = 0;

const syncStatus = {
  enabled: false,
  mode: 'local',
  hydrated: false,
  direction: null,
  lastSyncAt: null,
  lastError: null,
  totalBatchesSynced: 0
};

let tursoClient = null;

const getTursoConfig = () => {
  const rawUrl = (process.env.TURSO_DATABASE_URL || '').trim();
  const authToken = (process.env.TURSO_AUTH_TOKEN || '').trim();
  if (!rawUrl || !authToken) return null;
  const httpUrl = rawUrl.replace(/^libsql:\/\//i, 'https://');
  return { url: httpUrl, authToken };
};

const isWriteSql = (sql) => {
  const cleaned = String(sql || '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--.*$/gm, ' ')
    .trim()
    .toUpperCase();
  return /^(INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP|VACUUM|REINDEX)\b/.test(cleaned);
};

const splitSqlStatements = (sql) => {
  const stmts = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;

  const text = String(sql || '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      current += ch;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        current += '*/';
        i++;
        inBlockComment = false;
        continue;
      }
      current += ch;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (ch === '-' && next === '-') {
        inLineComment = true;
        current += '--';
        i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        current += '/*';
        i++;
        continue;
      }
    }

    if (ch === "'" && !inDouble) {
      if (inSingle && next === "'") {
        current += "''";
        i++;
        continue;
      }
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
    } else if (ch === ';' && !inSingle && !inDouble) {
      const trimmed = current.trim();
      if (trimmed) stmts.push(trimmed);
      current = '';
      continue;
    }
    current += ch;
  }

  const tail = current.trim();
  if (tail) stmts.push(tail);
  return stmts;
};

const normalizeVal = (v) => {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'bigint') return Number(v);
  if (Buffer.isBuffer(v)) return new Uint8Array(v);
  return v;
};

const normalizeArgs = (rawArgs) => {
  if (!rawArgs || rawArgs.length === 0) return [];
  const flat = (rawArgs.length === 1 && Array.isArray(rawArgs[0])) ? rawArgs[0] : rawArgs;
  return flat.map(normalizeVal);
};

const executeBatchWithRetry = async (stmts) => {
  if (!tursoClient || !stmts || stmts.length === 0) return;
  try {
    await tursoClient.batch(stmts, 'write');
  } catch (err) {
    // Retry once on transient HTTP blip
    await new Promise((resolve) => setTimeout(resolve, 400));
    await tursoClient.batch(stmts, 'write');
  }
};

const enqueueStatements = (stmts) => {
  if (!tursoClient || !stmts || stmts.length === 0) return;
  pendingWrites += stmts.length;
  const copy = stmts.map((s) => ({ sql: s.sql, args: s.args || [] }));

  writeQueue = writeQueue
    .then(async () => {
      try {
        await executeBatchWithRetry(copy);
        syncStatus.lastSyncAt = new Date().toISOString();
        syncStatus.lastError = null;
        syncStatus.totalBatchesSynced += 1;
      } catch (err) {
        syncStatus.lastError = err.message;
        console.error('[TursoSync] Write sync error:', err.message);
      } finally {
        pendingWrites = Math.max(0, pendingWrites - copy.length);
      }
    });
};

const recordWrite = (sql, args = []) => {
  if (!syncStatus.enabled || isHydrating || !isWriteSql(sql)) return;
  const entry = { sql, args };
  if (txStack.length > 0) {
    txStack[txStack.length - 1].push(entry);
  } else {
    enqueueStatements([entry]);
  }
};

/**
 * Wraps better-sqlite3's prepare, exec, and transaction methods to mirror committed writes to Turso.
 */
const instrumentDatabase = (db) => {
  const origPrepare = db.prepare.bind(db);
  const origExec = db.exec.bind(db);
  const origTransaction = db.transaction.bind(db);

  db.prepare = (sql) => {
    const stmt = origPrepare(sql);
    const origRun = stmt.run.bind(stmt);
    stmt.run = (...args) => {
      const result = origRun(...args);
      if (syncStatus.enabled && !isHydrating && isWriteSql(sql)) {
        recordWrite(sql, normalizeArgs(args));
      }
      return result;
    };
    return stmt;
  };

  db.exec = (sql) => {
    const result = origExec(sql);
    if (syncStatus.enabled && !isHydrating) {
      const writeStmts = splitSqlStatements(sql)
        .filter((s) => isWriteSql(s))
        .map((s) => ({ sql: s, args: [] }));
      if (writeStmts.length > 0) {
        if (txStack.length > 0) {
          txStack[txStack.length - 1].push(...writeStmts);
        } else {
          enqueueStatements(writeStmts);
        }
      }
    }
    return result;
  };

  const wrapTxCallable = (origCallable) => (...txArgs) => {
    const buf = [];
    txStack.push(buf);
    try {
      const res = origCallable(...txArgs);
      txStack.pop();
      if (buf.length > 0 && syncStatus.enabled && !isHydrating) {
        if (txStack.length > 0) {
          txStack[txStack.length - 1].push(...buf);
        } else {
          enqueueStatements(buf);
        }
      }
      return res;
    } catch (err) {
      txStack.pop();
      throw err;
    }
  };

  db.transaction = (fn) => {
    const origTx = origTransaction(fn);
    const wrapped = wrapTxCallable(origTx);
    wrapped.deferred = wrapTxCallable(origTx.deferred);
    wrapped.immediate = wrapTxCallable(origTx.immediate);
    wrapped.exclusive = wrapTxCallable(origTx.exclusive);
    wrapped.default = wrapped;
    return wrapped;
  };
};

/**
 * Ensures initial store admin, superadmin, restaurant name, tables, and sample menu exist on an empty database.
 */
const ensureInitialSeed = async (db) => {
  const seedSampleData = (process.env.SEED_SAMPLE_DATA || 'true').trim().toLowerCase() !== 'false';
  const storeAdminCount = db.prepare("SELECT COUNT(*) as count FROM admins WHERE role IN ('admin', 'manager')").get();
  if ((storeAdminCount?.count || 0) === 0) {
    const defaultPassword = (process.env.INITIAL_ADMIN_PASSWORD || 'admin123').trim();
    const extraAdmin = (process.env.INITIAL_ADMIN_EMAIL || '').trim().toLowerCase();
    const defaultAdmins = (!seedSampleData && extraAdmin)
      ? [extraAdmin]
      : ['admin@restro.com', 'shahvidit15@gmail.com'];
    if (extraAdmin && !defaultAdmins.includes(extraAdmin)) {
      defaultAdmins.push(extraAdmin);
    }

    const hash = await bcrypt.hash(defaultPassword, 10);
    for (const email of defaultAdmins) {
      const exists = db.prepare('SELECT id FROM admins WHERE LOWER(email) = LOWER(?)').get(email);
      if (!exists) {
        db.prepare('INSERT INTO admins (email, password_hash, role, name) VALUES (?, ?, ?, ?)')
          .run(email, hash, 'admin', email.split('@')[0]);
      }
    }
    console.log('[DB Bootstrap] Seeded default admin accounts.');
  }

  // Ensure Super Admin exists
  const superAdminExists = db.prepare("SELECT id FROM admins WHERE role = 'superadmin' LIMIT 1").get();
  if (!superAdminExists) {
    const saEmail = (process.env.SUPER_ADMIN_EMAIL || 'superadmin@restro.com').trim().toLowerCase();
    const saPass = (process.env.SUPER_ADMIN_PASSWORD || 'superadmin123').trim();
    const saHash = await bcrypt.hash(saPass, 10);
    const taken = db.prepare('SELECT id FROM admins WHERE LOWER(email) = LOWER(?)').get(saEmail);
    if (taken) {
      db.prepare("UPDATE admins SET role = 'superadmin', password_hash = ?, name = COALESCE(NULLIF(name, ''), 'Super Admin') WHERE id = ?")
        .run(saHash, taken.id);
    } else {
      db.prepare("INSERT INTO admins (email, password_hash, role, name) VALUES (?, ?, 'superadmin', 'Super Admin')")
        .run(saEmail, saHash);
    }
    console.log(`[DB Bootstrap] Ensured Super Admin: ${saEmail}`);
  }

  // Apply RESTAURANT_NAME on first boot if provided and unset or default migration value
  const envBrand = (process.env.RESTAURANT_NAME || '').trim();
  if (envBrand) {
    const curNameRow = db.prepare("SELECT value FROM restaurant_settings WHERE key = 'restaurant_name'").get();
    if (!curNameRow) {
      db.prepare(
        "INSERT INTO restaurant_settings (key, value, updated_at) VALUES ('restaurant_name', ?, datetime('now'))"
      ).run(envBrand);
    } else if (!curNameRow.value || curNameRow.value === 'Yummy Bites') {
      db.prepare(
        "UPDATE restaurant_settings SET value = ?, updated_at = datetime('now') WHERE key = 'restaurant_name'"
      ).run(envBrand);
    }
  }

  if (!seedSampleData) {
    console.log('[DB Bootstrap] SEED_SAMPLE_DATA=false; skipping sample tables and starter menu.');
    return;
  }

  const tablesCheck = db.prepare("SELECT COUNT(*) as count FROM tables WHERE id NOT IN (9991, 9992) AND COALESCE(is_deleted, 0) = 0").get();
  if ((tablesCheck?.count || 0) === 0) {
    const insertTable = db.prepare('INSERT INTO tables (table_number, capacity, slug, is_deleted) VALUES (?, ?, ?, 0)');
    for (let i = 1; i <= 5; i++) {
      insertTable.run(`T${i}`, 4, `t${i}`);
    }
    console.log('[DB Bootstrap] Seeded initial 5 tables.');
  }

  const menuCheck = db.prepare('SELECT COUNT(*) as count FROM menu_items WHERE is_hidden = 0').get();
  if ((menuCheck?.count || 0) === 0) {
    const sampleItems = [
      { name: 'Paneer Tikka', description: 'Char-grilled cottage cheese marinated in spiced yogurt', price: 260, cost: 90, category: 'Starters', is_veg: 1, tags: '["Spicy"]' },
      { name: 'Chicken Tikka', description: 'Tender smoky chicken skewers with mint chutney', price: 320, cost: 120, category: 'Starters', is_veg: 0, tags: '["Spicy"]' },
      { name: 'Margherita Pizza', description: 'Classic mozzarella & fresh basil flatbread pizza', price: 299, cost: 100, category: 'Mains', is_veg: 1, tags: '[]' },
      { name: 'Dal Makhani', description: 'Slow-simmered black lentils finished with cream & butter', price: 240, cost: 80, category: 'Mains', is_veg: 1, tags: '[]' },
      { name: 'Butter Naan', description: 'Soft tandoor-baked leavened flatbread brushed with butter', price: 60, cost: 18, category: 'Breads', is_veg: 1, tags: '[]' },
      { name: 'Cold Coffee', description: 'Rich iced espresso blended with creamy milk & cocoa', price: 140, cost: 35, category: 'Beverages', is_veg: 1, tags: '[]' },
      { name: 'Brownie Sundae', description: 'Warm fudge brownie topped with vanilla ice cream', price: 190, cost: 60, category: 'Desserts', is_veg: 1, tags: '[]' }
    ];
    const insertMenu = db.prepare(
      'INSERT INTO menu_items (name, description, price, cost_price, category, is_veg, tags, is_available) VALUES (?, ?, ?, ?, ?, ?, ?, 1)'
    );
    for (const item of sampleItems) {
      insertMenu.run(item.name, item.description, item.price, item.cost, item.category, item.is_veg, item.tags);
    }
    console.log('[DB Bootstrap] Seeded sample starter menu.');
  }
};

const makeIdempotentCreateSql = (sql) => {
  return String(sql || '')
    .replace(/^CREATE\s+TABLE\s+(?!IF\s+NOT\s+EXISTS)/i, 'CREATE TABLE IF NOT EXISTS ')
    .replace(/^CREATE\s+(UNIQUE\s+)?INDEX\s+(?!IF\s+NOT\s+EXISTS)/i, 'CREATE $1INDEX IF NOT EXISTS ');
};

const sortTablesByForeignKeys = (db, tableNames) => {
  const tableSet = new Set(tableNames);
  const deps = new Map();
  for (const t of tableNames) {
    const fks = db.prepare(`PRAGMA foreign_key_list("${t}")`).all();
    const parents = new Set(
      fks.map((fk) => fk.table).filter((p) => p && p !== t && tableSet.has(p))
    );
    deps.set(t, parents);
  }

  const ordered = [];
  const visited = new Set();
  const visiting = new Set();

  const visit = (t) => {
    if (visited.has(t) || visiting.has(t)) return;
    visiting.add(t);
    for (const parent of deps.get(t) || []) {
      visit(parent);
    }
    visiting.delete(t);
    visited.add(t);
    ordered.push(t);
  };

  for (const t of tableNames) visit(t);
  return ordered;
};

const pushLocalSnapshotToTurso = async (db) => {
  console.log('[TursoSync] Pushing initial local schema & data snapshot to Turso...');
  const schemaRows = db.prepare(`
    SELECT type, name, sql
    FROM sqlite_master
    WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
    ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 ELSE 2 END, name
  `).all();

  const ddlStmts = schemaRows.map((r) => ({ sql: makeIdempotentCreateSql(r.sql), args: [] }));
  for (let i = 0; i < ddlStmts.length; i += 25) {
    await tursoClient.batch(ddlStmts.slice(i, i + 25), 'write');
  }

  const rawTables = schemaRows.filter((r) => r.type === 'table').map((r) => r.name);
  const parentFirst = sortTablesByForeignKeys(db, rawTables);
  const childFirst = [...parentFirst].reverse();

  for (const table of childFirst) {
    await tursoClient.execute(`DELETE FROM "${table}"`);
  }

  for (const table of parentFirst) {
    const rows = db.prepare(`SELECT * FROM "${table}"`).all();
    if (rows.length === 0) continue;
    const cols = Object.keys(rows[0]);
    const colList = cols.map((c) => `"${c}"`).join(', ');
    const placeholders = cols.map(() => '?').join(', ');
    const insertSql = `INSERT INTO "${table}" (${colList}) VALUES (${placeholders})`;

    for (let i = 0; i < rows.length; i += 80) {
      const chunk = rows.slice(i, i + 80).map((row) => ({
        sql: insertSql,
        args: cols.map((c) => normalizeVal(row[c]))
      }));
      await tursoClient.batch(chunk, 'write');
    }
  }

  syncStatus.direction = 'pushed_to_turso';
  syncStatus.hydrated = true;
  syncStatus.lastSyncAt = new Date().toISOString();
  console.log(`[TursoSync] Initial snapshot pushed (${parentFirst.length} tables).`);
};

const ensureTursoColumnsMatchLocal = async (db) => {
  const localTables = db.prepare(`
    SELECT name, sql FROM sqlite_master
    WHERE type = 'table' AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
  `).all();

  const tursoTablesRes = await tursoClient.execute(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
  );
  const tursoTableSet = new Set(tursoTablesRes.rows.map((r) => r.name));

  for (const tbl of localTables) {
    if (!tursoTableSet.has(tbl.name)) {
      await tursoClient.execute(makeIdempotentCreateSql(tbl.sql));
      continue;
    }
    const localCols = db.prepare(`PRAGMA table_info("${tbl.name}")`).all();
    const tursoColsRes = await tursoClient.execute(`PRAGMA table_info("${tbl.name}")`);
    const tursoColNames = new Set(tursoColsRes.rows.map((r) => r.name));
    for (const col of localCols) {
      if (!tursoColNames.has(col.name)) {
        const typeClause = col.type ? ` ${col.type}` : '';
        const defaultClause = col.dflt_value !== null ? ` DEFAULT ${col.dflt_value}` : '';
        try {
          await tursoClient.execute(`ALTER TABLE "${tbl.name}" ADD COLUMN "${col.name}"${typeClause}${defaultClause}`);
        } catch (e) {
          console.warn(`[TursoSync] Column sync warning on ${tbl.name}.${col.name}:`, e.message);
        }
      }
    }
  }
};

const hydrateLocalFromTurso = async (db) => {
  console.log('[TursoSync] Hydrating local SQLite from Turso...');
  await ensureTursoColumnsMatchLocal(db);

  const tursoTablesRes = await tursoClient.execute(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
  );
  const tursoTables = new Set(tursoTablesRes.rows.map((r) => r.name));

  const localTables = db.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
  `).all().map((r) => r.name);

  isHydrating = true;
  db.pragma('foreign_keys = OFF');
  try {
    const syncTx = db.transaction((tableSnapshots) => {
      for (const { table, cols, rows } of tableSnapshots) {
        db.prepare(`DELETE FROM "${table}"`).run();
        if (rows.length === 0) continue;
        const colList = cols.map((c) => `"${c}"`).join(', ');
        const placeholders = cols.map(() => '?').join(', ');
        const insertStmt = db.prepare(`INSERT INTO "${table}" (${colList}) VALUES (${placeholders})`);
        for (const r of rows) {
          insertStmt.run(...cols.map((c) => (r[c] === undefined ? null : r[c])));
        }
      }
    });

    const snapshots = [];
    for (const table of localTables) {
      if (!tursoTables.has(table)) continue;
      const localCols = db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name);
      const tursoColsRes = await tursoClient.execute(`PRAGMA table_info("${table}")`);
      const tursoColSet = new Set(tursoColsRes.rows.map((r) => r.name));
      const sharedCols = localCols.filter((c) => tursoColSet.has(c));
      if (sharedCols.length === 0) continue;

      const selectCols = sharedCols.map((c) => `"${c}"`).join(', ');
      const dataRes = await tursoClient.execute(`SELECT ${selectCols} FROM "${table}"`);
      snapshots.push({ table, cols: sharedCols, rows: dataRes.rows });
    }

    syncTx(snapshots);
    syncStatus.direction = 'pulled_from_turso';
    syncStatus.hydrated = true;
    syncStatus.lastSyncAt = new Date().toISOString();
    console.log(`[TursoSync] Local SQLite hydrated from Turso (${snapshots.length} tables).`);
  } finally {
    db.pragma('foreign_keys = ON');
    isHydrating = false;
  }
};

const initTursoSync = async (db) => {
  const cfg = getTursoConfig();
  if (!cfg) {
    syncStatus.enabled = false;
    syncStatus.mode = 'local';
    await ensureInitialSeed(db);
    return { ...syncStatus };
  }

  tursoClient = createClient({ url: cfg.url, authToken: cfg.authToken });
  syncStatus.enabled = true;
  syncStatus.mode = 'turso-hybrid';

  try {
    const tblRes = await tursoClient.execute(
      "SELECT COUNT(*) as cnt FROM sqlite_master WHERE type='table' AND name='admins'"
    );
    const hasAdminsTable = Number(tblRes.rows[0]?.cnt || 0) > 0;
    let tursoAdminCount = 0;
    if (hasAdminsTable) {
      const cntRes = await tursoClient.execute('SELECT COUNT(*) as cnt FROM admins');
      tursoAdminCount = Number(cntRes.rows[0]?.cnt || 0);
    }

    if (tursoAdminCount > 0) {
      await hydrateLocalFromTurso(db);
      await ensureInitialSeed(db);
    } else {
      isHydrating = true;
      try {
        await ensureInitialSeed(db);
      } finally {
        isHydrating = false;
      }
      await pushLocalSnapshotToTurso(db);
    }
    const configuredFrontend = getConfiguredFrontendUrl();
    if (configuredFrontend) {
      await ensureTableQrCodesForBaseUrl(db, configuredFrontend);
    }
    syncStatus.lastError = null;
  } catch (err) {
    syncStatus.lastError = err.message;
    console.error('[TursoSync] Startup sync warning (falling back to local DB):', err.message);
    await ensureInitialSeed(db);
    const configuredFrontend = getConfiguredFrontendUrl();
    if (configuredFrontend) {
      try { await ensureTableQrCodesForBaseUrl(db, configuredFrontend); } catch {}
    }
  }

  return { ...syncStatus };
};

const flushTursoSync = async (timeoutMs = 5000) => {
  if (!syncStatus.enabled) return true;
  const timeout = new Promise((resolve) => setTimeout(() => resolve(false), timeoutMs));
  const done = writeQueue.then(() => true).catch(() => false);
  return Promise.race([done, timeout]);
};

const getTursoStatus = () => ({
  ...syncStatus,
  pendingWrites
});

module.exports = {
  instrumentDatabase,
  initTursoSync,
  flushTursoSync,
  getTursoStatus,
  ensureInitialSeed
};
