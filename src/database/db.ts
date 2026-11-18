// ─────────────────────────────────────────────────────────────
// BAZA: SQLite faylına qoşulma və köməkçi funksiyalar.
//
// Bütün data bir faylda saxlanılır: data/passengers.db
// Proqram açılanda migrations/ qovluğundakı yeni SQL faylları
// avtomatik tətbiq olunur (cədvəllər yaranır/dəyişir).
// ─────────────────────────────────────────────────────────────
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readdirSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export type Db = DatabaseSync;

const projectRoot = resolve(import.meta.dirname, '../..');
export const DB_PATH = resolve(projectRoot, process.env.DB_PATH ?? 'data/passengers.db');

/** Bazanı açır, ayarları qoyur, lazım olan migration-ları tətbiq edir. */
export function openDb(path: string = DB_PATH): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;      -- oxuma və yazma bir-birini gözləmir
    PRAGMA synchronous = NORMAL;    -- WAL ilə təhlükəsizdir, HDD-də sürətlidir
    PRAGMA foreign_keys = ON;       -- olmayan masaya/məhsula sifariş yazılmasın
    PRAGMA busy_timeout = 5000;
  `);
  runMigrations(db);
  return db;
}

/**
 * Funksiyanı bir tranzaksiyada icra edir: ya hamısı yazılır, ya heç biri.
 * Məsələn ödəniş zamanı elektrik kəsilsə, yarımçıq çek qalmır.
 */
export function tx<T>(db: Db, work: () => T): T {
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

// ── Sorğu köməkçiləri: SQL yaz, cavabı hazır tipdə al ──

/** Bir sətir qaytarır (yoxdursa undefined). */
export function one<T>(db: Db, sql: string, ...params: SQLInputValue[]): T | undefined {
  return db.prepare(sql).get(...params) as T | undefined;
}

/** Bütün sətirləri qaytarır. */
export function all<T>(db: Db, sql: string, ...params: SQLInputValue[]): T[] {
  return db.prepare(sql).all(...params) as T[];
}

/** Yazma əmri (INSERT/UPDATE/DELETE). Yeni sətrin id-sini və dəyişən sətir sayını qaytarır. */
export function run(db: Db, sql: string, ...params: SQLInputValue[]) {
  const r = db.prepare(sql).run(...params);
  return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
}

// ── Migration-lar ──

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
