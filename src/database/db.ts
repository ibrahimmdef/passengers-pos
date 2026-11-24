// ─────────────────────────────────────────────────────────────
// DATABASE: connecting to the SQLite file, plus query helpers.
//
// All data lives in one file: data/passengers.db
// On startup, new SQL files in migrations/ are applied
// automatically (tables are created/changed).
// ─────────────────────────────────────────────────────────────
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readdirSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export type Db = DatabaseSync;

const projectRoot = resolve(import.meta.dirname, '../..');
export const DB_PATH = resolve(projectRoot, process.env.DB_PATH ?? 'data/passengers.db');

/** Opens the database, sets pragmas, applies pending migrations. */
export function openDb(path: string = DB_PATH): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;      -- readers and writers don’t block each other
    PRAGMA synchronous = FULL;      -- every sale is on the disk at once, even if the power goes off
    PRAGMA foreign_keys = ON;       -- reject orders for missing tables/products
    PRAGMA busy_timeout = 5000;
  `);
  runMigrations(db);
  return db;
}

/**
 * Runs the function in a transaction: either everything is written or nothing.
 * E.g. a power cut during payment never leaves a half-written order.
 */
export function tx<T>(db: Db, work: () => T): T {
  if (db.isTransaction) return work(); // already inside one: join it
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// ── Query helpers: write SQL, get typed rows back ──

/** Returns one row (undefined if none). */
export function one<T>(db: Db, sql: string, ...params: SQLInputValue[]): T | undefined {
  return db.prepare(sql).get(...params) as T | undefined;
}

/** Returns all rows. */
export function all<T>(db: Db, sql: string, ...params: SQLInputValue[]): T[] {
  return db.prepare(sql).all(...params) as T[];
}

/** Write statement (INSERT/UPDATE/DELETE). Returns the new row id and the number of changed rows. */
export function run(db: Db, sql: string, ...params: SQLInputValue[]) {
  const r = db.prepare(sql).run(...params);
  return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
}

// ── Migrations ──

function runMigrations(db: Db): void {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const applied = new Set(all<{ name: string }>(db, 'SELECT name FROM schema_migrations').map((r) => r.name));
  const dir = join(import.meta.dirname, 'migrations');
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

  for (const file of files) {
    if (applied.has(file)) continue;
    tx(db, () => {
      db.exec(readFileSync(join(dir, file), 'utf8'));
      run(db, "INSERT INTO schema_migrations VALUES (?, datetime('now','localtime'))", file);
    });
  }
}
