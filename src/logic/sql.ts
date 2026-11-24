// ─────────────────────────────────────────────────────────────
// SQL (ERP → SQL): ask the database anything with a SELECT.
//   • Runs on a separate READ-ONLY connection: a mistake can't change or delete data
//     (INSERT / UPDATE / DELETE / DROP are refused by SQLite itself).
//   • Only questions are accepted: SELECT, WITH, PRAGMA, EXPLAIN.
//   • At most 1000 rows are shown.
//   • PIN hashes and login sessions stay hidden (no one can copy a login from here).
//   Money is stored in qəpik: 580 = 5.80 ₼ (divide by 100.0).
// ─────────────────────────────────────────────────────────────
import { DatabaseSync } from 'node:sqlite';
import { DB_PATH } from '../database/db.ts';
import { UserError } from './errors.ts';

export const MAX_ROWS = 1000;

export interface QueryResult {
  columns: string[];
  rows: unknown[][];
  /** More rows than MAX_ROWS were found (only the first ones are kept) */
  cut: boolean;
  ms: number;
}

let reader: DatabaseSync | null = null;
let readerPath = '';
/** The read-only connection (opened once). `path` is for tests. */
function readOnly(path = DB_PATH): DatabaseSync {
  if (!reader || readerPath !== path) {
    reader?.close();
    reader = new DatabaseSync(path, { readOnly: true });
    readerPath = path;
  }
  return reader;
}

/** The query without its comments (-- … and /\* … *\/), to see what kind of statement it is */
const withoutComments = (sql: string) => sql.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').trim();

export function runQuery(sql: string, path?: string): QueryResult {
  const clean = withoutComments(sql);
  if (!clean) throw new UserError('Write a query, for example: SELECT * FROM products');
  if (!/^(select|with|pragma|explain)\b/i.test(clean)) {
    throw new UserError('Only questions are allowed here (SELECT …). Nothing can be changed from this page.');
  }
  if (/^attach\b|;\s*\S/i.test(clean.replace(/;\s*$/, ''))) throw new UserError('One query at a time, please.');
  if (/\bpin_hash\b|\bsessions\b/i.test(clean)) throw new UserError('PINs and logins are not shown here.');
  if (/^select\s+\*[\s\S]*\bfrom\s+users\b/i.test(clean)) throw new UserError('Choose the columns of users by name (PINs are not shown), e.g. SELECT id, name, role FROM users');
  const started = performance.now();
  let stmt;
  try {
    stmt = readOnly(path).prepare(clean);
  } catch (err) {
    throw new UserError(`SQL error: ${(err as Error).message}`);
  }
  const columns = stmt.columns().map((c) => c.name);
  const rows: unknown[][] = [];
  let cut = false;
  try {
    stmt.setReturnArrays(true);
    for (const row of stmt.iterate()) {
      if (rows.length === MAX_ROWS) { cut = true; break; }
      rows.push(row as unknown as unknown[]);
    }
  } catch (err) {
    throw new UserError(`SQL error: ${(err as Error).message}`);
  }
  return { columns, rows, cut, ms: Math.round(performance.now() - started) };
}

/** Tables and their columns, for the list next to the query box */
export function tablesAndColumns(path?: string): { name: string; columns: string[] }[] {
  const db = readOnly(path);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'sessions' ORDER BY name").all() as { name: string }[];
  return tables.map((t) => ({
    name: t.name,
    columns: (db.prepare(`SELECT name FROM pragma_table_info(?)`).all(t.name) as { name: string }[]).map((c) => c.name).filter((c) => c !== 'pin_hash'),
  }));
}

/** Ready-made questions to start from */
export const EXAMPLES: { label: string; sql: string }[] = [
  { label: 'Sales per day this month', sql: `SELECT business_date AS day, count(*) AS orders,
  sum(total) / 100.0 AS sales, sum(cash_amount) / 100.0 AS cash, sum(card_amount) / 100.0 AS card
FROM orders
WHERE status = 'paid' AND business_date >= date('now', 'start of month')
GROUP BY business_date ORDER BY business_date DESC` },
  { label: 'Best sellers this month', sql: `SELECT oi.name AS product, sum(oi.qty - oi.treat_qty) AS sold,
  sum((oi.qty - oi.treat_qty) * oi.unit_price) / 100.0 AS sales
FROM order_items oi JOIN orders o ON o.id = oi.order_id
WHERE o.status = 'paid' AND o.business_date >= date('now', 'start of month')
GROUP BY oi.name ORDER BY sold DESC LIMIT 20` },
  { label: 'Expenses this month', sql: `SELECT date, category, note, paid_from, amount / 100.0 AS amount
FROM expenses
WHERE date >= date('now', 'start of month')
ORDER BY date DESC` },
  { label: 'Sales per cashier this month', sql: `SELECT u.name AS cashier, count(*) AS orders, sum(o.total) / 100.0 AS sales
FROM orders o LEFT JOIN users u ON u.id = o.closed_by
WHERE o.status = 'paid' AND o.business_date >= date('now', 'start of month')
GROUP BY o.closed_by ORDER BY sales DESC` },
  { label: 'Ingredients in stock', sql: `SELECT name, stock_qty, unit, cost_per_1000 / 100.0 AS cost_per_1000
FROM ingredients WHERE active = 1 ORDER BY name` },
];
