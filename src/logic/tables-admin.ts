// ─────────────────────────────────────────────────────────────
// MANAGING TABLES (ERP → Tables)
//
//   • Add, rename, retype or hide tables. Type: Floor (dine in) or Takeaway
//     (reports split sales by type). There can be several takeaway "tables"
//     (e.g. Takeaway, Wolt, Bolt Food), but at least one stays shown.
//   • Staff is one special table — it always stays, its type can’t change.
//   • A table with an open order can’t be hidden.
// ─────────────────────────────────────────────────────────────
import { type Db, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import type { Table } from './types.ts';

export function listAllTables(db: Db): Table[] {
  return all<Table>(db, "SELECT * FROM tables ORDER BY kind = 'dine_in' DESC, sort, id");
}

/** Types you can choose for a table (Staff is one fixed table) */
export const TABLE_TYPES = ['dine_in', 'takeaway'] as const;
type TableType = (typeof TABLE_TYPES)[number];
const isType = (k: string): k is TableType => (TABLE_TYPES as readonly string[]).includes(k);

export function addTable(db: Db, name: string, kind = 'dine_in'): void {
  const clean = name.trim();
  if (!clean) throw new UserError('Enter a table name.');
  if (!isType(kind)) throw new UserError('Choose the type: Floor or Takeaway.');
  if (one(db, 'SELECT 1 FROM tables WHERE name = ?', clean)) throw new UserError(`${clean} already exists.`);
  const nextSort = one<{ n: number }>(db, 'SELECT coalesce(max(sort), 0) + 1 AS n FROM tables WHERE kind = ?', kind)!.n;
  run(db, 'INSERT INTO tables (name, kind, sort) VALUES (?, ?, ?)', clean, kind, nextSort);
}

/** At least one shown takeaway table must stay (other than `id`) */
export function lastTakeaway(db: Db, id: number): boolean {
  return !one(db, "SELECT 1 FROM tables WHERE kind = 'takeaway' AND active = 1 AND id != ?", id);
}

export function updateTable(db: Db, id: number, name: string, active: boolean, kind?: string): void {
  const table = one<Table>(db, 'SELECT * FROM tables WHERE id = ?', id);
  if (!table) throw new UserError('Table not found.');
  const clean = name.trim();
  if (!clean) throw new UserError('Table name can’t be empty.');
  if (one(db, 'SELECT 1 FROM tables WHERE name = ? AND id != ?', clean, id)) throw new UserError(`${clean} already exists.`);
  const newKind = table.kind === 'staff' || kind === undefined ? table.kind : kind;
  if (newKind !== table.kind && !isType(newKind)) throw new UserError('Choose the type: Floor or Takeaway.');
  if (table.kind === 'takeaway' && table.active && (newKind !== 'takeaway' || !active) && lastTakeaway(db, id)) {
    throw new UserError('At least one Takeaway table must stay.');
  }

  if (!active && table.active) {
    if (table.kind === 'staff') throw new UserError(`${table.name} can’t be hidden.`);
    if (one(db, "SELECT 1 FROM orders WHERE table_id = ? AND status = 'open'", id)) {
      throw new UserError(`${table.name} has an open order. Close it first.`);
    }
  }
  run(db, 'UPDATE tables SET name = ?, active = ?, kind = ? WHERE id = ?', clean, active ? 1 : 0, newKind, id);
}
