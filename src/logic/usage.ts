// ─────────────────────────────────────────────────────────────
// USAGE AND STOCK HISTORY (ERP → Usage)
//
//   Stock only changes through moves (ingredient_moves, stock_moves), so
//   "what was in stock on a day" = the sum of the moves up to the end of that day
//   (the working day ends at 02:00). Its value uses the cost of that day
//   (cost_history, filled by database triggers whenever a cost changes).
//
//   Usage of a month, per ingredient / counted item:
//     at start + received − sold (by recipe) − staff − waste ± count = at end
//     By recipe   = sold + staff (what the recipes say was used)
//     Over recipe = waste + what the counts found missing (− what they found extra)
//     Loss ₼      = value of the waste + value of the count difference
//   "Starting stock" moves count as the start, "Delivery deleted" as less received.
// ─────────────────────────────────────────────────────────────
import { type Db, all } from '../database/db.ts';
import { DAY_ENDS_AT_HOUR } from './money.ts';
import type { Qepik } from './types.ts';

const DAY = (col: string) => `date(${col}, '-${DAY_ENDS_AT_HOUR} hours')`;

export interface StockOnDay {
  kind: 'ingredient' | 'product';
  id: number;
  name: string;
  /** g / ml / pcs */
  unit: string;
  qty: number;
  /** Cost that day: ingredient per 1000 units, product per piece (qepik) */
  cost: Qepik;
  /** qty × cost (0 when the stock is below 0) */
  value: Qepik;
}

/** The two kinds of stock share one query shape. */
const SOURCES = [
  { kind: 'ingredient', items: "SELECT id, name, unit, active, 1000 AS per FROM ingredients", moves: 'ingredient_moves', col: 'ingredient_id' },
  { kind: 'product', items: "SELECT id, name, 'pcs' AS unit, active, 1 AS per FROM products WHERE track_stock = 1", moves: 'stock_moves', col: 'product_id' },
] as const;

/** Everything in stock at the end of working day `date` ("2026-11-19"), with its value that day. */
export function stockOnDay(db: Db, date: string): StockOnDay[] {
  const rows: StockOnDay[] = [];
  for (const s of SOURCES) {
    const list = all<{ id: number; name: string; unit: string; per: number; qty: number; cost: number; active: number }>(db, `
      SELECT x.id, x.name, x.unit, x.per, x.active,
        (SELECT coalesce(sum(m.qty_delta), 0) FROM ${s.moves} m WHERE m.${s.col} = x.id AND ${DAY('m.created_at')} <= ?1) AS qty,
        coalesce(
          (SELECT h.cost FROM cost_history h WHERE h.kind = '${s.kind}' AND h.item_id = x.id AND ${DAY('h.changed_at')} <= ?1 ORDER BY h.changed_at DESC, h.id DESC LIMIT 1),
          (SELECT h.cost FROM cost_history h WHERE h.kind = '${s.kind}' AND h.item_id = x.id ORDER BY h.changed_at, h.id LIMIT 1),
          0) AS cost
      FROM (${s.items}) x
      ORDER BY x.name`, date);
    for (const r of list) {
      if (r.qty === 0 && !r.active) continue;
      rows.push({ kind: s.kind, id: r.id, name: r.name, unit: r.unit, qty: r.qty, cost: r.cost, value: r.qty > 0 ? Math.round((r.qty * r.cost) / r.per) : 0 });
    }
  }
  return rows;
}

export interface UsageRow {
  kind: 'ingredient' | 'product';
  id: number;
  name: string;
  unit: string;
  atStart: number;
  received: number;
  sold: number;
  staff: number;
  waste: number;
  /** Count differences: + found extra, − missing */
  counted: number;
  atEnd: number;
  /** sold + staff */
  byRecipe: number;
  /** waste − counted: used above the recipes */
  overRecipe: number;
  /** Value of the waste and the count difference (missing − extra), qepik */
  loss: Qepik;
}

/** Usage of every ingredient and counted item in `month` ("2026-11"). */
export function usageInMonth(db: Db, month: string): UsageRow[] {
  const out: UsageRow[] = [];
  const isStart = "coalesce(m.note, '') = 'Starting stock'";
  const isCount = "m.reason = 'adjust' AND coalesce(m.note, '') NOT IN ('Starting stock', 'Delivery deleted')";
  for (const s of SOURCES) {
    const list = all<Omit<UsageRow, 'kind' | 'atEnd' | 'byRecipe' | 'overRecipe'> & { active: number }>(db, `
      SELECT x.id, x.name, x.unit, x.active,
        (SELECT coalesce(sum(b.qty_delta), 0) FROM ${s.moves} b WHERE b.${s.col} = x.id AND ${DAY('b.created_at')} < ?1)
          + coalesce(sum(CASE WHEN ${isStart} THEN m.qty_delta END), 0) AS atStart,
        coalesce(sum(CASE WHEN (m.reason = 'purchase' AND NOT ${isStart}) OR m.note = 'Delivery deleted' THEN m.qty_delta END), 0) AS received,
        coalesce(-sum(CASE WHEN m.reason = 'sale' THEN m.qty_delta END), 0) AS sold,
        coalesce(-sum(CASE WHEN m.reason = 'staff' THEN m.qty_delta END), 0) AS staff,
        coalesce(-sum(CASE WHEN m.reason = 'waste' THEN m.qty_delta END), 0) AS waste,
        coalesce(sum(CASE WHEN ${isCount} THEN m.qty_delta END), 0) AS counted,
        coalesce(sum(CASE WHEN m.reason = 'waste' THEN coalesce(m.cost, 0)
                          WHEN ${isCount} AND m.qty_delta < 0 THEN coalesce(m.cost, 0)
                          WHEN ${isCount} THEN -coalesce(m.cost, 0) END), 0) AS loss
      FROM (${s.items}) x
      LEFT JOIN ${s.moves} m ON m.${s.col} = x.id AND substr(${DAY('m.created_at')}, 1, 7) = ?2
      GROUP BY x.id
      ORDER BY x.name`, `${month}-01`, month);
    for (const r of list) {
      const atEnd = r.atStart + r.received - r.sold - r.staff - r.waste + r.counted;
      const byRecipe = r.sold + r.staff;
      if (!r.active && atEnd === 0 && byRecipe === 0 && r.received === 0 && r.atStart === 0) continue;
      const { active: _active, ...row } = r;
      out.push({ kind: s.kind, ...row, atEnd, byRecipe, overRecipe: r.waste - r.counted });
    }
  }
  return out;
}
