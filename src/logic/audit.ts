// ─────────────────────────────────────────────────────────────
// CHANGE LOG (ERP → Change log): who changed what, and when.
//
//   • Every ERP form goes through handleForm (routes/admin.ts), which writes one line
//     here after it succeeds: the person, the page, the green message, and the details.
//   • When the form edits one thing (/admin/products/12 …) the row is read before and
//     after, and the details say what changed: "price 5.80 → 6.00".
//   • Some POS actions (cancel order, remove a cash out) write a line too.
//   • PINs are never written.
// ─────────────────────────────────────────────────────────────
import { type Db, one, all, run } from '../database/db.ts';
import { azn } from './money.ts';

export interface ChangeLine {
  id: number;
  at: string;
  user_name: string | null;
  area: string;
  action: string;
  detail: string;
}

/** Writes one line. Never fails the action it describes. */
export function logChange(db: Db, userId: number | null, area: string, action: string, detail = ''): void {
  try {
    run(db, 'INSERT INTO change_log (user_id, area, action, detail) VALUES (?, ?, ?, ?)', userId, area, action, detail.slice(0, 1000));
  } catch {
    // the log is a helper; a problem here must not stop the real work
  }
}

/** Newest first; optionally one working day ("2026-11-20") and / or one person. */
export function listChanges(db: Db, filter: { date?: string; userId?: number } = {}, limit = 300): ChangeLine[] {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (filter.date) { where.push("date(c.at, '-2 hours') = ?"); params.push(filter.date); }
  if (filter.userId) { where.push('c.user_id = ?'); params.push(filter.userId); }
  return all<ChangeLine>(db, `
    SELECT c.id, c.at, u.name AS user_name, c.area, c.action, c.detail
    FROM change_log c LEFT JOIN users u ON u.id = c.user_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY c.id DESC LIMIT ?`, ...params, limit);
}

// ── Which page edits which table (for "before → after") ──

const PAGES: Record<string, { area: string; table?: string }> = {
  products: { area: 'Products', table: 'products' },
  categories: { area: 'Products', table: 'categories' },
  ingredients: { area: 'Ingredients', table: 'ingredients' },
  stock: { area: 'Counted items', table: 'products' },
  tables: { area: 'Tables', table: 'tables' },
  'table-areas': { area: 'Tables', table: 'table_areas' },
  suppliers: { area: 'Suppliers', table: 'suppliers' },
  users: { area: 'Users', table: 'users' },
  salaries: { area: 'Monthly payments', table: 'payroll' },
  expenses: { area: 'Expenses', table: 'expenses' },
  'expense-types': { area: 'Expenses', table: 'expense_types' },
  orders: { area: 'Sales', table: 'orders' },
  shifts: { area: 'Shifts' },
  settings: { area: 'Settings' },
  cash: { area: 'Cash & bank' },
};

/** Columns never shown in the log */
const HIDDEN = new Set(['pin_hash', 'created_at', 'sort', 'image']);
/** Columns holding money (qepik) → shown as "5.80 ₼" */
const MONEY = new Set(['price', 'unit_cost', 'cost_per_1000', 'monthly', 'amount', 'subtotal', 'discount', 'total',
  'cash_amount', 'card_amount', 'refunded_amount', 'refunded_cash', 'cash_received', 'change_given', 'discount_fixed']);

type Row = Record<string, unknown>;
export interface Snapshot { area: string; table?: string; id?: number; before?: Row }

/** Reads the thing a form is about to change ("/admin/products/12/…" → products row 12). */
export function snapshot(db: Db, path: string): Snapshot {
  const [, , page = '', idText] = path.split('?')[0]!.split('/');
  const known = PAGES[page] ?? { area: page ? page[0]!.toUpperCase() + page.slice(1) : 'ERP' };
  const id = Number(idText);
  if (!known.table || !Number.isInteger(id) || id <= 0) return { area: known.area };
  return { area: known.area, table: known.table, id, before: one<Row>(db, `SELECT * FROM ${known.table} WHERE id = ?`, id) };
}

/** "name: Latte · price: 5.80 ₼ → 6.00 ₼" — what changed between the snapshot and now. */
export function changesSince(db: Db, snap: Snapshot): string {
  if (!snap.table || !snap.id || !snap.before) return '';
  const after = one<Row>(db, `SELECT * FROM ${snap.table} WHERE id = ?`, snap.id);
  const label = String(snap.before.name ?? `#${snap.id}`);
  if (!after) return `${label}: deleted`;
  const parts: string[] = [];
  for (const [key, old] of Object.entries(snap.before)) {
    if (HIDDEN.has(key) || after[key] === old) continue;
    parts.push(`${key}: ${show(key, old)} → ${show(key, after[key])}`);
  }
  return parts.length ? `${label} · ${parts.join(' · ')}` : '';
}

function show(key: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (MONEY.has(key) && typeof v === 'number') return azn(v);
  if (key === 'active' || key === 'track_stock') return v ? 'yes' : 'no';
  return String(v);
}

/** What the form sent, short: "name: Latte · price: 6.00" (PINs and empty fields left out). */
export function formSummary(body: unknown): string {
  if (!body || typeof body !== 'object') return '';
  return Object.entries(body as Record<string, unknown>)
    .filter(([k, v]) => !/pin|back|password/i.test(k) && v !== '' && v !== undefined)
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`)
    .join(' · ')
    .slice(0, 600);
}
