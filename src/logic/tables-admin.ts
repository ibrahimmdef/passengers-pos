// ─────────────────────────────────────────────────────────────
// MANAGING TABLES (ERP → Tables)
//
//   • Add, rename or hide floor tables.
//   • Takeaway and Staff are special tables — they can’t be hidden.
//   • A table with an open order can’t be hidden.
// ─────────────────────────────────────────────────────────────
import { type Db, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import type { Table } from './types.ts';

export function listAllTables(db: Db): Table[] {
  return all<Table>(db, "SELECT * FROM tables ORDER BY kind = 'dine_in' DESC, sort, id");
}

export function addTable(db: Db, name: string): void {
  const clean = name.trim();
  if (!clean) throw new UserError('Enter a table name.');
  if (one(db, 'SELECT 1 FROM tables WHERE name = ?', clean)) throw new UserError(`${clean} already exists.`);
  const nextSort = one<{ n: number }>(db, "SELECT coalesce(max(sort), 0) + 1 AS n FROM tables WHERE kind = 'dine_in'")!.n;
  run(db, "INSERT INTO tables (name, kind, sort) VALUES (?, 'dine_in', ?)", clean, nextSort);
}

export function updateTable(db: Db, id: number, name: string, active: boolean): void {
  const table = one<Table>(db, 'SELECT * FROM tables WHERE id = ?', id);
  if (!table) throw new UserError('Table not found.');
  const clean = name.trim();
  if (!clean) throw new UserError('Table name can’t be empty.');
  if (one(db, 'SELECT 1 FROM tables WHERE name = ? AND id != ?', clean, id)) throw new UserError(`${clean} already exists.`);

  if (!active && table.active) {
    if (table.kind !== 'dine_in') throw new UserError(`${table.name} can’t be hidden.`);
    if (one(db, "SELECT 1 FROM orders WHERE table_id = ? AND status = 'open'", id)) {
      throw new UserError(`${table.name} has an open order. Close it first.`);
    }
  }
  run(db, 'UPDATE tables SET name = ?, active = ? WHERE id = ?', clean, active ? 1 : 0, id);
}
