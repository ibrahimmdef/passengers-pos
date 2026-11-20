// ─────────────────────────────────────────────────────────────
// MANAGING TABLES (ERP → Tables)
//
//   • Areas: where dine-in tables stand — Floor, Terrace, Upstairs … (add, rename,
//     remove an empty one). The POS shows each area under its own heading.
//   • Each table has a type: one of the areas (a dine-in table) or Takeaway.
//     Reports split sales into dine in / takeaway / staff. There can be several
//     takeaway "tables" (e.g. Takeaway, Wolt, Bolt Food), but at least one stays shown.
//   • Staff is one special table — it always stays, its type can’t change.
//   • A table with an open order can’t be hidden.
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import type { Table, TableKind } from './types.ts';

export interface TableArea {
  id: number;
  name: string;
  /** Tables in it (shown or hidden) */
  tables: number;
}

export function listAllTables(db: Db): Table[] {
  return all<Table>(db, `
    SELECT t.* FROM tables t LEFT JOIN table_areas a ON a.id = t.area_id
    ORDER BY t.kind = 'dine_in' DESC, coalesce(a.sort, 0), a.id, t.sort, t.id`);
}

export function listAreas(db: Db): TableArea[] {
  return all<TableArea>(db, `
    SELECT a.id, a.name, (SELECT count(*) FROM tables WHERE area_id = a.id) AS tables
    FROM table_areas a ORDER BY a.sort, a.id`);
}

export function addArea(db: Db, name: string): void {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) throw new UserError('Write the area name, for example Terrace.');
  if (clean.length > 30) throw new UserError('Keep the name short (30 letters at most).');
  if (one(db, 'SELECT 1 FROM table_areas WHERE name = ?', clean)) throw new UserError(`${clean} already exists.`);
  run(db, 'INSERT INTO table_areas (name, sort) VALUES (?, (SELECT coalesce(max(sort), 0) + 1 FROM table_areas))', clean);
}

export function renameArea(db: Db, id: number, name: string): void {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) throw new UserError('The area name can’t be empty.');
  if (one(db, 'SELECT 1 FROM table_areas WHERE name = ? AND id != ?', clean, id)) throw new UserError(`${clean} already exists.`);
  run(db, 'UPDATE table_areas SET name = ? WHERE id = ?', clean, id);
}

/** Only an empty area can be removed (move or remove its tables first); one area always stays. */
export function removeArea(db: Db, id: number): void {
  tx(db, () => {
    const area = one<{ name: string }>(db, 'SELECT name FROM table_areas WHERE id = ?', id);
    if (!area) throw new UserError('Area not found.');
    if (one(db, 'SELECT 1 FROM tables WHERE area_id = ?', id)) throw new UserError(`${area.name} still has tables. Move them to another area first.`);
    if (one<{ n: number }>(db, 'SELECT count(*) AS n FROM table_areas')!.n <= 1) throw new UserError('At least one area must stay.');
    run(db, 'DELETE FROM table_areas WHERE id = ?', id);
  });
}

/**
 * The "Type" chosen in the form: "area-3" (a dine-in table in area 3) or "takeaway".
 * Older forms sent "dine_in": that means the first area.
 */
function parseType(db: Db, type: string): { kind: TableKind; areaId: number | null } {
  if (type === 'takeaway') return { kind: 'takeaway', areaId: null };
  const id = type === 'dine_in'
    ? one<{ id: number }>(db, 'SELECT id FROM table_areas ORDER BY sort, id LIMIT 1')?.id
    : /^area-\d+$/.test(type) ? one<{ id: number }>(db, 'SELECT id FROM table_areas WHERE id = ?', Number(type.slice(5)))?.id : undefined;
  if (!id) throw new UserError('Choose the type: an area (Floor, Terrace …) or Takeaway.');
  return { kind: 'dine_in', areaId: id };
}

export function addTable(db: Db, name: string, type = 'dine_in'): void {
  const clean = name.trim();
  if (!clean) throw new UserError('Enter a table name.');
  const { kind, areaId } = parseType(db, type);
  if (one(db, 'SELECT 1 FROM tables WHERE name = ?', clean)) throw new UserError(`${clean} already exists.`);
  const nextSort = one<{ n: number }>(db, 'SELECT coalesce(max(sort), 0) + 1 AS n FROM tables WHERE kind = ?', kind)!.n;
  run(db, 'INSERT INTO tables (name, kind, sort, area_id) VALUES (?, ?, ?, ?)', clean, kind, nextSort, areaId);
}

/** At least one shown takeaway table must stay (other than `id`) */
export function lastTakeaway(db: Db, id: number): boolean {
  return !one(db, "SELECT 1 FROM tables WHERE kind = 'takeaway' AND active = 1 AND id != ?", id);
}

export function updateTable(db: Db, id: number, name: string, active: boolean, type?: string): void {
  const table = one<Table>(db, 'SELECT * FROM tables WHERE id = ?', id);
  if (!table) throw new UserError('Table not found.');
  const clean = name.trim();
  if (!clean) throw new UserError('Table name can’t be empty.');
  if (one(db, 'SELECT 1 FROM tables WHERE name = ? AND id != ?', clean, id)) throw new UserError(`${clean} already exists.`);
  const next = table.kind === 'staff' || type === undefined ? { kind: table.kind, areaId: table.area_id } : parseType(db, type);
  if (table.kind === 'takeaway' && table.active && (next.kind !== 'takeaway' || !active) && lastTakeaway(db, id)) {
    throw new UserError('At least one Takeaway table must stay.');
  }

  if (!active && table.active) {
    if (table.kind === 'staff') throw new UserError(`${table.name} can’t be hidden.`);
    if (one(db, "SELECT 1 FROM orders WHERE table_id = ? AND status = 'open'", id)) {
      throw new UserError(`${table.name} has an open order. Close it first.`);
    }
  }
  run(db, 'UPDATE tables SET name = ?, active = ?, kind = ?, area_id = ? WHERE id = ?', clean, active ? 1 : 0, next.kind, next.areaId, id);
}
