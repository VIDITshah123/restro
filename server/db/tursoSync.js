const crypto = require('crypto');
const { createClient } = require('@libsql/client');

let client = null;
let lastSyncAt = null;
let lastSyncError = null;
let pullSucceeded = false;
let isPushing = false;
let pendingPush = false;
let syncTimer = null;
const tableDigests = new Map();

const isTursoConfigured = () => {
  const url = (process.env.TURSO_DATABASE_URL || '').trim();
  const token = (process.env.TURSO_AUTH_TOKEN || '').trim();
  return Boolean(url && token);
};

const getTursoClient = () => {
  if (!isTursoConfigured()) return null;
  if (!client) {
    client = createClient({
      url: process.env.TURSO_DATABASE_URL.trim(),
      authToken: process.env.TURSO_AUTH_TOKEN.trim(),
    });
  }
  return client;
};

const hashRows = (rows, schemaSql = '') => {
  return crypto
    .createHash('sha1')
    .update(schemaSql + '\n' + JSON.stringify(rows))
    .digest('hex');
};

const quoteIdent = (name) => `"${String(name).replace(/"/g, '""')}"`;

const chunkArray = (arr, size = 50) => {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
};

const toSqlValue = (v) => {
  if (v === undefined) return null;
  if (typeof v === 'bigint') return Number(v);
  return v;
};

/**
 * Pulls existing database tables and rows from Turso into local SQLite at startup.
 * Must complete BEFORE migrations/server start when Turso is configured.
 */
const pullFromTurso = async (db) => {
  const turso = getTursoClient();
  if (!turso) return { enabled: false, pulled: false };

  try {
    const tablesRes = await turso.execute(`
      SELECT name, sql FROM sqlite_master
      WHERE type = 'table'
        AND name NOT LIKE 'sqlite_%'
        AND name NOT LIKE '_litestream%'
        AND name NOT LIKE 'libsql_%'
      ORDER BY name ASC
    `);
    const remoteTables = tablesRes.rows || [];
    if (remoteTables.length === 0) {
      pullSucceeded = true;
      console.log('[Turso] Remote database is empty — will initialize from local migrations.');
      return { enabled: true, pulled: false, emptyRemote: true };
    }

    const remoteData = [];
    for (const tbl of remoteTables) {
      if (!tbl.sql) continue;
      const rowsRes = await turso.execute(`SELECT * FROM ${quoteIdent(tbl.name)}`);
      const cols = rowsRes.columns || [];
      const plainRows = (rowsRes.rows || []).map((row) => {
        const obj = {};
        for (const col of cols) {
          obj[col] = toSqlValue(row[col]);
        }
        return obj;
      });
      remoteData.push({ name: tbl.name, sql: tbl.sql, cols, rows: plainRows });
    }

    let remoteSeq = [];
    try {
      const seqRes = await turso.execute('SELECT name, seq FROM sqlite_sequence');
      remoteSeq = seqRes.rows || [];
    } catch {
      // sqlite_sequence may not exist yet
    }

    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        for (const tbl of remoteData) {
          const safeCreateSql = String(tbl.sql).replace(
            /^CREATE TABLE\s+(?!IF NOT EXISTS)/i,
            'CREATE TABLE IF NOT EXISTS '
          );
          db.exec(safeCreateSql);

          const localCols = db
            .prepare(`PRAGMA table_info(${quoteIdent(tbl.name)})`)
            .all()
            .map((c) => c.name);
          const localColSet = new Set(localCols);
          const commonCols = tbl.cols.filter((c) => localColSet.has(c));

          db.prepare(`DELETE FROM ${quoteIdent(tbl.name)}`).run();

          if (commonCols.length > 0 && tbl.rows.length > 0) {
            const colList = commonCols.map(quoteIdent).join(', ');
            const placeholders = commonCols.map(() => '?').join(', ');
            const insertStmt = db.prepare(
              `INSERT INTO ${quoteIdent(tbl.name)} (${colList}) VALUES (${placeholders})`
            );
            for (const row of tbl.rows) {
              insertStmt.run(...commonCols.map((c) => toSqlValue(row[c])));
            }
          }
        }

        if (remoteSeq.length > 0) {
          try {
            db.prepare('DELETE FROM sqlite_sequence').run();
            const seqStmt = db.prepare('INSERT OR REPLACE INTO sqlite_sequence (name, seq) VALUES (?, ?)');
            for (const s of remoteSeq) {
              seqStmt.run(s.name, Number(s.seq) || 0);
            }
          } catch {
            // sqlite_sequence not created yet
          }
        }
      })();
    } finally {
      db.pragma('foreign_keys = ON');
    }

    // Seed table digest baseline so pulled tables aren't immediately re-uploaded
    tableDigests.clear();
    const localTables = db
      .prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .all();
    for (const lt of localTables) {
      const rows = db.prepare(`SELECT * FROM ${quoteIdent(lt.name)}`).all();
      tableDigests.set(lt.name, hashRows(rows, lt.sql || ''));
    }

    pullSucceeded = true;
    lastSyncAt = new Date().toISOString();
    lastSyncError = null;
    console.log(`[Turso] Pulled ${remoteData.length} tables cleanly.`);
    return { enabled: true, pulled: true, tableCount: remoteData.length };
  } catch (err) {
    lastSyncError = err.message;
    console.error('[Turso] Startup pull error:', err.message);
    return { enabled: true, pulled: false, error: err.message };
  }
};

/**
 * Syncs only changed local SQLite tables (and new schema DDL) up to Turso.
 */
const pushToTurso = async (db, { force = false } = {}) => {
  const turso = getTursoClient();
  if (!turso) return { enabled: false, pushed: false };

  if (!pullSucceeded && !force) {
    // Safety: do not push if startup pull failed (prevents wiping remote DB after network blip)
    return { enabled: true, pushed: false, skipped: 'pull_not_completed' };
  }

  if (isPushing) {
    pendingPush = true;
    return { enabled: true, pushed: false, queued: true };
  }

  isPushing = true;
  try {
    const localTables = db
      .prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC")
      .all();

    const remoteTablesRes = await turso.execute(`
      SELECT name FROM sqlite_master
      WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_litestream%' AND name NOT LIKE 'libsql_%'
    `);
    const remoteTableSet = new Set((remoteTablesRes.rows || []).map((r) => r.name));

    let syncedTables = 0;

    for (const lt of localTables) {
      if (!lt.sql) continue;
      const rows = db.prepare(`SELECT * FROM ${quoteIdent(lt.name)}`).all();
      const digest = hashRows(rows, lt.sql);

      if (!force && remoteTableSet.has(lt.name) && tableDigests.get(lt.name) === digest) {
        continue;
      }

      if (!remoteTableSet.has(lt.name)) {
        const createSql = String(lt.sql).replace(
          /^CREATE TABLE\s+(?!IF NOT EXISTS)/i,
          'CREATE TABLE IF NOT EXISTS '
        );
        await turso.execute(createSql);
      } else {
        // Ensure any newly migrated columns exist on remote table
        const localColsInfo = db.prepare(`PRAGMA table_info(${quoteIdent(lt.name)})`).all();
        const remoteColsRes = await turso.execute(`PRAGMA table_info(${quoteIdent(lt.name)})`);
        const remoteColSet = new Set((remoteColsRes.rows || []).map((r) => r.name));
        for (const col of localColsInfo) {
          if (!remoteColSet.has(col.name)) {
            const colType = col.type || 'TEXT';
            const defPart = col.dflt_value !== null ? ` DEFAULT ${col.dflt_value}` : (col.notnull ? " DEFAULT ''" : '');
            await turso.execute(
              `ALTER TABLE ${quoteIdent(lt.name)} ADD COLUMN ${quoteIdent(col.name)} ${colType}${defPart}`
            );
          }
        }
      }

      // Sync rows cleanly in batch chunks
      const cols = db.prepare(`PRAGMA table_info(${quoteIdent(lt.name)})`).all().map((c) => c.name);
      if (rows.length === 0) {
        await turso.batch(
          ['PRAGMA foreign_keys = OFF', `DELETE FROM ${quoteIdent(lt.name)}`],
          'write'
        );
      } else {
        const colList = cols.map(quoteIdent).join(', ');
        const placeholders = cols.map(() => '?').join(', ');
        const insertSql = `INSERT INTO ${quoteIdent(lt.name)} (${colList}) VALUES (${placeholders})`;

        const rowChunks = chunkArray(rows, 50);
        for (let idx = 0; idx < rowChunks.length; idx++) {
          const stmts = [];
          if (idx === 0) {
            stmts.push('PRAGMA foreign_keys = OFF');
            stmts.push(`DELETE FROM ${quoteIdent(lt.name)}`);
          }
          for (const row of rowChunks[idx]) {
            stmts.push({ sql: insertSql, args: cols.map((c) => toSqlValue(row[c])) });
          }
          await turso.batch(stmts, 'write');
        }
      }

      tableDigests.set(lt.name, digest);
      syncedTables += 1;
    }

    if (syncedTables > 0) {
      // Ensure indexes and sqlite_sequence match
      const indexes = db
        .prepare("SELECT sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%'")
        .all();
      for (const ix of indexes) {
        const safeIdx = String(ix.sql).replace(/^CREATE (UNIQUE )?INDEX\s+(?!IF NOT EXISTS)/i, 'CREATE $1INDEX IF NOT EXISTS ');
        try {
          await turso.execute(safeIdx);
        } catch {
          // Ignore already-exists index variations
        }
      }

      try {
        const seqRows = db.prepare('SELECT name, seq FROM sqlite_sequence').all();
        if (seqRows.length > 0) {
          const seqStmts = ['DELETE FROM sqlite_sequence'];
          for (const s of seqRows) {
            seqStmts.push({ sql: 'INSERT OR REPLACE INTO sqlite_sequence (name, seq) VALUES (?, ?)', args: [s.name, s.seq] });
          }
          await turso.batch(seqStmts, 'write');
        }
      } catch {
        // sqlite_sequence may not exist
      }
    }

    lastSyncAt = new Date().toISOString();
    lastSyncError = null;
    if (syncedTables > 0) {
      console.log(`[Turso] Synced ${syncedTables} updated table(s) to cloud.`);
    }
    return { enabled: true, pushed: true, syncedTables };
  } catch (err) {
    lastSyncError = err.message;
    console.error('[Turso] Push error:', err.message);
    return { enabled: true, pushed: false, error: err.message };
  } finally {
    isPushing = false;
    if (pendingPush) {
      pendingPush = false;
      scheduleSync(db, 500);
    }
  }
};

const scheduleSync = (db, delayMs = 1500) => {
  if (!isTursoConfigured()) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    pushToTurso(db);
  }, delayMs);
};

const flushSync = async (db) => {
  if (!isTursoConfigured()) return;
  if (syncTimer) {
    clearTimeout(syncTimer);
    syncTimer = null;
  }
  await pushToTurso(db);
};

const getTursoStatus = () => ({
  configured: isTursoConfigured(),
  pullSucceeded,
  lastSyncAt,
  lastSyncError,
  isPushing
});

module.exports = {
  isTursoConfigured,
  pullFromTurso,
  pushToTurso,
  scheduleSync,
  flushSync,
  getTursoStatus
};
