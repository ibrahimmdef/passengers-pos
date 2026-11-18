// ─────────────────────────────────────────────────────────────
// REPORTS: staff use, daily sales, dashboard numbers
//
// KEY RULE: revenue, sales and profit come ONLY from orders with status = 'paid'.
// status = 'staff' never counts towards any money figure —
// it only reduces stock and shows up in the "Staff use" report below.
// ─────────────────────────────────────────────────────────────
import { type Db, one, all } from '../database/db.ts';
import { businessDate } from './money.ts';
import type { Qepik } from './types.ts';
import type { Unit } from './units.ts';

/** This month: "2026-11" */
export function currentMonth(): string {
  return businessDate().slice(0, 7);
}

/** Move months: ("2026-01", -1) → "2025-12" */
export function shiftMonth(month: string, delta: number): string {
  const [year = 0, mon = 1] = month.split('-').map(Number);
  const d = new Date(Date.UTC(year, mon - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export interface StaffUsageRow {
  product_id: number;
  name: string;
  category: string;
  qty: number;
  /** Value at menu prices — for reference only, not a cost or revenue */
  menu_value: Qepik;
}

export interface StaffUsage {
  month: string;
  products: StaffUsageRow[];
  totals: { orders: number; qty: number; menu_value: Qepik; days: number; cost: Qepik };
}

/** Products used by staff during the month. */
export function staffUsage(db: Db, month: string): StaffUsage {
  const products = all<StaffUsageRow>(db, `
    SELECT oi.product_id, oi.name, c.name AS category,
      sum(oi.qty) AS qty, sum(oi.qty * oi.unit_price) AS menu_value
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    JOIN products p ON p.id = oi.product_id
    JOIN categories c ON c.id = p.category_id
    WHERE o.status = 'staff' AND substr(o.paid_at, 1, 7) = ?
    GROUP BY oi.product_id
    ORDER BY qty DESC, oi.name`, month);

  const totals = one<StaffUsage['totals']>(db, `
    SELECT count(DISTINCT o.id) AS orders,
      coalesce(sum(oi.qty), 0) AS qty,
      coalesce(sum(oi.qty * oi.unit_price), 0) AS menu_value,
      coalesce(sum(oi.qty * coalesce(oi.unit_cost, 0)), 0) AS cost,
      count(DISTINCT substr(o.paid_at, 1, 10)) AS days
    FROM orders o JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status = 'staff' AND substr(o.paid_at, 1, 7) = ?`, month)!;

  return { month, products, totals };
}

export interface StaffIngredientRow {
  name: string;
  unit: Unit;
  qty: number;
}

/** Ingredients used by staff during the month (from recipes of staff orders). */
export function staffIngredientUsage(db: Db, month: string): StaffIngredientRow[] {
  return all<StaffIngredientRow>(db, `
    SELECT i.name, i.unit, -sum(m.qty_delta) AS qty
    FROM ingredient_moves m JOIN ingredients i ON i.id = m.ingredient_id
    WHERE m.reason = 'staff' AND substr(m.created_at, 1, 7) = ?
    GROUP BY m.ingredient_id ORDER BY i.name`, month);
}

// ══ Sales (status = 'paid' only) ═══════════════════════════

export interface SalesSummary {
  orders: number;
  revenue: Qepik;
  average: Qepik;
  cash: Qepik;
  card: Qepik;
  /** Cost of what was sold (frozen on each line when paid) */
  cost: Qepik;
  /** revenue − cost */
  profit: Qepik;
  /** Sold portions whose cost was 0 (no purchase price set yet) — profit is too high for these */
  itemsWithoutCost: number;
}

/** Sales for one day: order count, revenue, average order, cash/card split, cost and gross profit. */
export function salesSummary(db: Db, date: string): SalesSummary {
  const row = one<Omit<SalesSummary, 'average' | 'cost' | 'profit' | 'itemsWithoutCost'>>(db, `
    SELECT count(*) AS orders,
      coalesce(sum(total), 0) AS revenue,
      coalesce(sum(CASE WHEN payment_method = 'cash' THEN total END), 0) AS cash,
      coalesce(sum(CASE WHEN payment_method = 'card' THEN total END), 0) AS card
    FROM orders WHERE status = 'paid' AND business_date = ?`, date)!;
  const costs = one<{ cost: number; missing: number }>(db, `
    SELECT coalesce(sum(oi.qty * coalesce(oi.unit_cost, 0)), 0) AS cost,
      coalesce(sum(CASE WHEN coalesce(oi.unit_cost, 0) = 0 THEN oi.qty END), 0) AS missing
    FROM orders o JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status = 'paid' AND o.business_date = ?`, date)!;
  return {
    ...row,
    average: row.orders ? Math.round(row.revenue / row.orders) : 0,
    cost: costs.cost,
    profit: row.revenue - costs.cost,
    itemsWithoutCost: costs.missing,
  };
}

export interface DaySales {
  date: string;
  revenue: Qepik;
  orders: number;
  profit: Qepik;
}

/** Sales for the last N days, oldest first. Days without sales show 0. */
export function dailySales(db: Db, endDate: string, days = 7): DaySales[] {
  const rows = all<DaySales>(db, `
    SELECT o.business_date AS date, sum(o.total) AS revenue, count(*) AS orders,
      sum(o.total) - coalesce(sum((SELECT sum(qty * coalesce(unit_cost, 0)) FROM order_items WHERE order_id = o.id)), 0) AS profit
    FROM orders o WHERE o.status = 'paid' AND o.business_date > date(?, ?) AND o.business_date <= ?
    GROUP BY o.business_date`, endDate, `-${days} days`, endDate);
  const byDate = new Map(rows.map((r) => [r.date, r]));

  const result: DaySales[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(`${endDate}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - i);
    const date = d.toISOString().slice(0, 10);
    result.push(byDate.get(date) ?? { date, revenue: 0, orders: 0, profit: 0 });
  }
  return result;
}

export interface TopProduct {
  name: string;
  qty: number;
  revenue: Qepik;
  profit: Qepik;
}

/** Best-selling products of the day. */
export function topProducts(db: Db, date: string, limit = 5): TopProduct[] {
  return all<TopProduct>(db, `
    SELECT oi.name, sum(oi.qty) AS qty, sum(oi.qty * oi.unit_price) AS revenue,
      sum(oi.qty * (oi.unit_price - coalesce(oi.unit_cost, 0))) AS profit
    FROM orders o JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status = 'paid' AND o.business_date = ?
    GROUP BY oi.product_id ORDER BY qty DESC, revenue DESC LIMIT ?`, date, limit);
}

export interface SaleRow {
  id: number;
  day_no: number;
  table_name: string;
  status: 'open' | 'paid' | 'staff' | 'void';
  created_at: string;
  paid_at: string | null;
  payment_method: 'cash' | 'card' | null;
  total: Qepik;
  item_count: number;
}

/** All orders of a day (open, paid, staff, void) — for the Sales page. */
export function ordersOnDate(db: Db, date: string): SaleRow[] {
  return all<SaleRow>(db, `
    SELECT o.id, o.day_no, t.name AS table_name, o.status, o.created_at, o.paid_at, o.payment_method, o.total,
      (SELECT coalesce(sum(qty), 0) FROM order_items WHERE order_id = o.id) AS item_count
    FROM orders o JOIN tables t ON t.id = o.table_id
    WHERE o.business_date = ?
    ORDER BY o.day_no DESC`, date);
}

/** Number of tables with an open order right now. */
export function openTablesCount(db: Db): number {
  return one<{ n: number }>(db, "SELECT count(*) AS n FROM orders WHERE status = 'open'")!.n;
}
