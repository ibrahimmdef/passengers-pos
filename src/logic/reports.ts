// ─────────────────────────────────────────────────────────────
// REPORTS: staff use, daily sales, dashboard numbers
//
// KEY RULE: revenue, sales and gross profit come ONLY from orders with status = 'paid'.
// status = 'staff' is never a sale. It reduces stock, shows up in the "Staff use"
// report, and (only in the monthly report) its cost is counted as a loss in net profit.
// ─────────────────────────────────────────────────────────────
import { type Db, one, all } from '../database/db.ts';
import { businessDate, DAY_ENDS_AT_HOUR } from './money.ts';
import { shiftSummary, drawerDifference, drawerHistory, type DrawerRow, type ShiftSummary } from './shifts.ts';
import type { Qepik } from './types.ts';
import type { Unit } from './units.ts';
import { SPENT_KEY } from './expenses.ts';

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
    WHERE o.status = 'staff' AND substr(o.business_date, 1, 7) = ?
    GROUP BY oi.product_id
    ORDER BY qty DESC, oi.name`, month);

  const totals = one<StaffUsage['totals']>(db, `
    SELECT count(DISTINCT o.id) AS orders,
      coalesce(sum(oi.qty), 0) AS qty,
      coalesce(sum(oi.qty * oi.unit_price), 0) AS menu_value,
      coalesce(sum(oi.qty * coalesce(oi.unit_cost, 0)), 0) AS cost,
      count(DISTINCT o.business_date) AS days
    FROM orders o JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status = 'staff' AND substr(o.business_date, 1, 7) = ?`, month)!;

  return { month, products, totals };
}

export interface StaffDay {
  date: string;
  orders: number;
  qty: number;
  menu_value: Qepik;
  /** What it cost us — a loss in the profit */
  cost: Qepik;
  /** "Latte ×2, Croissant" */
  items: string;
  /** Who took it: "Aysel, Murad" */
  people: string;
}

/** Staff use per working day of the month, newest first (only days with staff use). */
export function staffDays(db: Db, month: string): StaffDay[] {
  return all<StaffDay>(db, `
    SELECT d.date, d.orders, d.qty, d.menu_value, d.cost,
      (SELECT group_concat(name || CASE WHEN q > 1 THEN ' ×' || q ELSE '' END, ', ') FROM (
        SELECT oi.name, sum(oi.qty) AS q FROM orders o JOIN order_items oi ON oi.order_id = o.id
        WHERE o.status = 'staff' AND o.business_date = d.date GROUP BY oi.product_id ORDER BY q DESC, oi.name)) AS items,
      (SELECT group_concat(name, ', ') FROM (
        SELECT DISTINCT coalesce(u.name, '—') AS name FROM orders o LEFT JOIN users u ON u.id = coalesce(o.closed_by, o.user_id)
        WHERE o.status = 'staff' AND o.business_date = d.date ORDER BY name)) AS people
    FROM (
      SELECT o.business_date AS date, count(DISTINCT o.id) AS orders, sum(oi.qty) AS qty,
        sum(oi.qty * oi.unit_price) AS menu_value, sum(oi.qty * coalesce(oi.unit_cost, 0)) AS cost
      FROM orders o JOIN order_items oi ON oi.order_id = o.id
      WHERE o.status = 'staff' AND substr(o.business_date, 1, 7) = ?
      GROUP BY o.business_date) d
    ORDER BY d.date DESC`, month);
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
    WHERE m.reason = 'staff' AND substr(date(m.created_at, '-${DAY_ENDS_AT_HOUR} hours'), 1, 7) = ?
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
      coalesce(sum(cash_amount), 0) AS cash,
      coalesce(sum(card_amount), 0) AS card
    FROM orders WHERE status = 'paid' AND business_date = ?`, date)!;
  const costs = one<{ cost: number; missing: number }>(db, `
    SELECT coalesce(sum((oi.qty - oi.treat_qty) * coalesce(oi.unit_cost, 0)), 0) AS cost,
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
    SELECT oi.name, sum(oi.qty - oi.treat_qty) AS qty, sum((oi.qty - oi.treat_qty) * oi.unit_price) AS revenue,
      sum((oi.qty - oi.treat_qty) * oi.unit_price - oi.qty * coalesce(oi.unit_cost, 0)) AS profit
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
  cash_amount: Qepik;
  card_amount: Qepik;
  discount: Qepik;
  discount_percent: number;
  total: Qepik;
  item_count: number;
  /** Menu value before the discount (treats left out) */
  subtotal: Qepik;
  /** What the goods cost us: sold portions + treats (frozen when closed; 0 while open) */
  cost: Qepik;
  /** Part of `cost` that was treats ("ikram") */
  treat_cost: Qepik;
  /** Who opened the order (or got it at a hand-over) */
  opened_by_name: string | null;
  /** Who paid / closed it (after "Switch user" this is the person who was logged in) */
  closed_by_name: string | null;
  shift_id: number | null;
  /** 1 = the first shift of that working day (which ends at 02:00), 2 = the second … */
  shift_no: number | null;
  /** Who opened that shift */
  shift_opened_by: string | null;
  /** Money given back (refund); 0 = not refunded */
  refunded_amount: Qepik;
}

const SALE_ROW = `
  SELECT o.id, o.day_no, t.name AS table_name, o.status, o.created_at, o.paid_at, o.payment_method, o.total,
    o.cash_amount, o.card_amount, o.discount, o.discount_percent, o.refunded_amount,
    (SELECT coalesce(sum(qty), 0) FROM order_items WHERE order_id = o.id) AS item_count,
    o.subtotal,
    (SELECT coalesce(sum(qty * coalesce(unit_cost, 0)), 0) FROM order_items WHERE order_id = o.id) AS cost,
    (SELECT coalesce(sum(treat_qty * coalesce(unit_cost, 0)), 0) FROM order_items WHERE order_id = o.id) AS treat_cost,
    uo.name AS opened_by_name, uc.name AS closed_by_name,
    o.shift_id, su.name AS shift_opened_by,
    (SELECT count(*) FROM shifts s2
      WHERE date(s2.opened_at, '-${DAY_ENDS_AT_HOUR} hours') = date(s.opened_at, '-${DAY_ENDS_AT_HOUR} hours') AND s2.id <= s.id) AS shift_no
  FROM orders o JOIN tables t ON t.id = o.table_id
  LEFT JOIN users uo ON uo.id = o.user_id
  LEFT JOIN users uc ON uc.id = o.closed_by
  LEFT JOIN shifts s ON s.id = o.shift_id
  LEFT JOIN users su ON su.id = s.opened_by`;

/** All orders of a day (open, paid, staff, void) — for the Sales page. */
export function ordersOnDate(db: Db, date: string): SaleRow[] {
  return all<SaleRow>(db, `${SALE_ROW} WHERE o.business_date = ? ORDER BY o.day_no DESC`, date);
}

/** One order (for its own page in ERP), or null */
export function saleRow(db: Db, orderId: number): SaleRow | null {
  return one<SaleRow>(db, `${SALE_ROW} WHERE o.id = ?`, orderId) ?? null;
}

/** All orders of a shift, newest first — shows who sold what when users switched. */
export function ordersInShift(db: Db, shiftId: number): SaleRow[] {
  return all<SaleRow>(db, `${SALE_ROW} WHERE o.shift_id = ? ORDER BY o.id DESC`, shiftId);
}

/** Number of tables with an open order right now. */
export function openTablesCount(db: Db): number {
  return one<{ n: number }>(db, "SELECT count(*) AS n FROM orders WHERE status = 'open'")!.n;
}

// ══ Sales by type and daily profit / loss ═══════════════════

export interface KindSales {
  orders: number;
  revenue: Qepik;
  profit: Qepik;
}

export interface DayByType {
  floor: KindSales;
  takeaway: KindSales;
  /** Staff use is never a sale: items, menu value and cost to us, for reference */
  staff: { orders: number; items: number; menuValue: Qepik; cost: Qepik };
}

/** One day split by table type: floor (dine in), takeaway, staff. */
export function salesByType(db: Db, date: string): DayByType {
  const rows = all<{ kind: string; orders: number; revenue: number; cost: number }>(db, `
    SELECT t.kind, count(*) AS orders, sum(o.total) AS revenue,
      coalesce(sum((SELECT sum(qty * coalesce(unit_cost, 0)) FROM order_items WHERE order_id = o.id)), 0) AS cost
    FROM orders o JOIN tables t ON t.id = o.table_id
    WHERE o.status = 'paid' AND o.business_date = ?
    GROUP BY t.kind`, date);
  const pick = (kind: string): KindSales => {
    const r = rows.find((x) => x.kind === kind);
    return r ? { orders: r.orders, revenue: r.revenue, profit: r.revenue - r.cost } : { orders: 0, revenue: 0, profit: 0 };
  };
  const staff = one<{ orders: number; items: number; menu: number; cost: number }>(db, `
    SELECT count(DISTINCT o.id) AS orders, coalesce(sum(oi.qty), 0) AS items,
      coalesce(sum(oi.qty * oi.unit_price), 0) AS menu, coalesce(sum(oi.qty * coalesce(oi.unit_cost, 0)), 0) AS cost
    FROM orders o JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status = 'staff' AND o.business_date = ?`, date)!;
  return { floor: pick('dine_in'), takeaway: pick('takeaway'), staff: { orders: staff.orders, items: staff.items, menuValue: staff.menu, cost: staff.cost } };
}

export interface DayResult {
  date: string;
  /** Paid orders */
  orders: number;
  /** Menu value of the paid orders before discounts */
  subtotal: Qepik;
  /** Discounts given (subtotal − revenue) */
  discount: Qepik;
  cash: Qepik;
  card: Qepik;
  revenue: Qepik;
  /** Cost of goods sold (paid orders) */
  cost: Qepik;
  /** revenue − cost */
  grossProfit: Qepik;
  /** Value of spoiled / thrown away goods that day (counted only in the monthly report) */
  waste: Qepik;
  /** Staff use at cost (what staff drank / ate) — never a sale, but it lowers the profit */
  staffCost: Qepik;
  /** Treats ("ikram") given to guests, at cost — not a sale, lowers the profit */
  treatCost: Qepik;
  /** How many pieces were given as treats */
  treatItems: number;
  /** Profit of the day: grossProfit − staffCost − treatCost. Below 0 = a loss */
  result: Qepik;
}

/** Profit or loss per day for the last N days, newest first. */
export function dailyResults(db: Db, endDate: string, days = 7): DayResult[] {
  const sales = new Map(all<{ date: string; orders: number; subtotal: number; discount: number; cash: number; card: number; revenue: number; cost: number; treats: number; treatItems: number }>(db, `
    SELECT o.business_date AS date, count(*) AS orders, sum(o.subtotal) AS subtotal, sum(o.discount) AS discount,
      sum(o.cash_amount) AS cash, sum(o.card_amount) AS card, sum(o.total) AS revenue,
      coalesce(sum((SELECT sum((qty - treat_qty) * coalesce(unit_cost, 0)) FROM order_items WHERE order_id = o.id)), 0) AS cost,
      coalesce(sum((SELECT sum(treat_qty * coalesce(unit_cost, 0)) FROM order_items WHERE order_id = o.id)), 0) AS treats,
      coalesce(sum((SELECT sum(treat_qty) FROM order_items WHERE order_id = o.id)), 0) AS treatItems
    FROM orders o WHERE o.status = 'paid' AND o.business_date > date(?, ?) AND o.business_date <= ?
    GROUP BY o.business_date`, endDate, `-${days} days`, endDate).map((r) => [r.date, r]));
  const staff = new Map(all<{ date: string; cost: number }>(db, `
    SELECT o.business_date AS date, sum(oi.qty * coalesce(oi.unit_cost, 0)) AS cost
    FROM orders o JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status = 'staff' AND o.business_date > date(?, ?) AND o.business_date <= ?
    GROUP BY o.business_date`, endDate, `-${days} days`, endDate).map((r) => [r.date, r.cost]));
  const waste = new Map(all<{ date: string; value: number }>(db, `
    SELECT date, sum(value) AS value FROM (
      SELECT date(created_at, '-${DAY_ENDS_AT_HOUR} hours') AS date, coalesce(cost, 0) AS value FROM ingredient_moves WHERE reason = 'waste'
      UNION ALL
      SELECT date(created_at, '-${DAY_ENDS_AT_HOUR} hours') AS date, coalesce(cost, 0) AS value FROM stock_moves WHERE reason = 'waste'
    ) WHERE date > date(?, ?) AND date <= ? GROUP BY date`, endDate, `-${days} days`, endDate).map((r) => [r.date, r.value]));

  const out: DayResult[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(`${endDate}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - i);
    const date = d.toISOString().slice(0, 10);
    const s = sales.get(date);
    const revenue = s?.revenue ?? 0;
    const cost = s?.cost ?? 0;
    const w = waste.get(date) ?? 0;
    const staffCost = staff.get(date) ?? 0;
    const treatCost = s?.treats ?? 0;
    out.push({
      date, orders: s?.orders ?? 0, subtotal: s?.subtotal ?? 0, discount: s?.discount ?? 0, cash: s?.cash ?? 0, card: s?.card ?? 0,
      revenue, cost, grossProfit: revenue - cost, waste: w, staffCost, treatCost, treatItems: s?.treatItems ?? 0, result: revenue - cost - staffCost - treatCost,
    });
  }
  return out;
}

// ══ Busy hours ══════════════════════════════════════════════

export interface HourSales {
  hour: number;
  orders: number;
  revenue: Qepik;
}

/** Paid sales per hour of the day (0–23) over the last `days` days up to `endDate`. */
export function salesByHour(db: Db, endDate: string, days: number): HourSales[] {
  const rows = all<HourSales>(db, `
    SELECT CAST(substr(paid_at, 12, 2) AS INTEGER) AS hour, count(*) AS orders, sum(total) AS revenue
    FROM orders WHERE status = 'paid' AND business_date > date(?, ?) AND business_date <= ?
    GROUP BY hour`, endDate, `-${days} days`, endDate);
  const byHour = new Map(rows.map((r) => [r.hour, r]));
  return Array.from({ length: 24 }, (_, hour) => byHour.get(hour) ?? { hour, orders: 0, revenue: 0 });
}

// ══ Whole-day report ════════════════════════════════════════

export interface DayReport {
  /** Working day (ends at 02:00) */
  date: string;
  day: DayResult;
  /** Every shift of that day, in order — the last one may still be open */
  shifts: ShiftSummary[];
  /** Everything sold that day, best sellers first */
  products: TopProduct[];
  /** The drawer money shift by shift, first shift on top: what changed before each shift and inside it */
  drawer: DrawerRow[];
  staffItems: number;
  /** Cash taken from the drawer that day (POS "Cash out") */
  cashOut: Qepik;
  /**
   * Day sales − the shifts' sales. Not 0 when a table was opened on one day and paid on the next:
   * the sale belongs to the day it was opened, the money to the shift that took it.
   */
  otherDay: Qepik;
}

/** One working day with all its shifts together (a Z report is only one shift). */
export function dayReport(db: Db, date: string): DayReport {
  const shifts = all<{ id: number }>(db,
    `SELECT id FROM shifts WHERE date(opened_at, '-${DAY_ENDS_AT_HOUR} hours') = ? ORDER BY id`, date).map((s) => shiftSummary(db, s.id));
  const day = dailyResults(db, date, 1)[0]!;
  return {
    date,
    day,
    otherDay: day.revenue - shifts.reduce((sum, s) => sum + s.revenue, 0),
    shifts,
    drawer: drawerHistory(db, date).reverse(),
    products: topProductsBetween(db, date, date, 1000).filter((p) => p.qty > 0),
    staffItems: salesByType(db, date).staff.items,
    cashOut: shifts.reduce((sum, s) => sum + s.cashOut, 0),
  };
}

export interface WorkDay {
  date: string;
  shifts: number;
  orders: number;
  revenue: Qepik;
}

/** The last working days that had a shift, newest first. */
export function workDays(db: Db, limit = 14): WorkDay[] {
  return all<WorkDay>(db, `
    SELECT d.date, d.shifts, count(o.id) AS orders, coalesce(sum(o.total), 0) AS revenue
    FROM (SELECT date(opened_at, '-${DAY_ENDS_AT_HOUR} hours') AS date, count(*) AS shifts FROM shifts GROUP BY 1) d
    LEFT JOIN orders o ON o.business_date = d.date AND o.status = 'paid'
    GROUP BY d.date ORDER BY d.date DESC LIMIT ?`, limit);
}

// ══ Monthly report ══════════════════════════════════════════

/** Best-selling products between two dates (inclusive). */
export function topProductsBetween(db: Db, from: string, to: string, limit = 10): TopProduct[] {
  return all<TopProduct>(db, `
    SELECT oi.name, sum(oi.qty - oi.treat_qty) AS qty, sum((oi.qty - oi.treat_qty) * oi.unit_price) AS revenue,
      sum((oi.qty - oi.treat_qty) * oi.unit_price - oi.qty * coalesce(oi.unit_cost, 0)) AS profit
    FROM orders o JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status = 'paid' AND o.business_date BETWEEN ? AND ?
    GROUP BY oi.product_id ORDER BY revenue DESC, qty DESC LIMIT ?`, from, to, limit);
}

export interface MonthReport {
  month: string;
  /** First and last day shown (the last is today in the current month) */
  from: string;
  to: string;
  /** Every day of the month so far, newest first */
  days: DayResult[];
  totals: { revenue: Qepik; cost: Qepik; grossProfit: Qepik; waste: Qepik; result: Qepik; staffCost: Qepik; treatCost: Qepik };
  orders: number;
  average: Qepik;
  /** Stock counts: value counted less than the system had (lost) and more (extra). */
  countLost: Qepik;
  countExtra: Qepik;
  /** Goods that left without a sale: staff use + treats (at cost) + waste + count difference (lost − extra) */
  losses: { waste: Qepik; count: Qepik; staff: Qepik; treats: Qepik; total: Qepik };
  /** grossProfit − losses.total */
  goodsProfit: Qepik;
  /** Money spent this month: salaries paid, market, repairs, extra, other — by the day it was paid.
   *  Supplier payments are left out (goods are already in cost of goods). */
  spent: { category: string; total: Qepik }[];
  spentTotal: Qepik;
  /** Counted drawers of the month: missing and extra money; total = extra − missing */
  drawer: { missing: Qepik; extra: Qepik; total: Qepik };
  /** goodsProfit − spentTotal + drawer.total: what the café really earned this month */
  netProfit: Qepik;
  top: TopProduct[];
}

/** Profit / loss of a whole month, day by day (paid orders only). */
export function monthReport(db: Db, month: string): MonthReport {
  const from = `${month}-01`;
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const today = businessDate();
  const to = lastDay < today ? lastDay : today;
  const days = to < from ? [] : dailyResults(db, to, Number(to.slice(8, 10)));
  const totals = days.reduce((t, d) => ({
    revenue: t.revenue + d.revenue, cost: t.cost + d.cost, grossProfit: t.grossProfit + d.grossProfit,
    waste: t.waste + d.waste, result: t.result + d.result, staffCost: t.staffCost + d.staffCost, treatCost: t.treatCost + d.treatCost,
  }), { revenue: 0, cost: 0, grossProfit: 0, waste: 0, result: 0, staffCost: 0, treatCost: 0 });
  const orders = one<{ n: number }>(db, "SELECT count(*) AS n FROM orders WHERE status = 'paid' AND business_date BETWEEN ? AND ?", from, to)!.n;
  const counts = one<{ lost: number; extra: number }>(db, `
    SELECT coalesce(sum(CASE WHEN qty_delta < 0 THEN cost END), 0) AS lost, coalesce(sum(CASE WHEN qty_delta > 0 THEN cost END), 0) AS extra
    FROM (
      SELECT qty_delta, cost, created_at FROM ingredient_moves WHERE reason = 'adjust' AND coalesce(note, '') NOT IN ('Delivery deleted', 'Starting stock')
      UNION ALL
      SELECT qty_delta, cost, created_at FROM stock_moves WHERE reason = 'adjust' AND coalesce(note, '') NOT IN ('Delivery deleted', 'Starting stock')
    ) WHERE date(created_at, '-${DAY_ENDS_AT_HOUR} hours') BETWEEN ? AND ?`, from, to)!;
  // Supplier payments are left out: what we bought becomes cost only when it is sold, wasted or lost.
  const spent = all<{ category: string; total: number }>(db, `
    SELECT ${SPENT_KEY} AS category, sum(e.amount) AS total FROM expenses e LEFT JOIN payroll pr ON pr.id = e.payroll_id
    WHERE e.category <> 'suppliers' AND e.date BETWEEN ? AND ? GROUP BY 1 ORDER BY total DESC`, from, lastDay);
  const spentTotal = spent.reduce((sum, c) => sum + c.total, 0);
  const losses = { waste: totals.waste, count: counts.lost - counts.extra, staff: totals.staffCost, treats: totals.treatCost, total: 0 };
  losses.total = losses.waste + losses.count + losses.staff + losses.treats;
  const goodsProfit = totals.grossProfit - losses.total;
  const drawer = drawerDifference(db, from, lastDay);
  return {
    month, from, to, days, totals, orders,
    average: orders ? Math.round(totals.revenue / orders) : 0,
    countLost: counts.lost,
    countExtra: counts.extra,
    losses, goodsProfit, spent, spentTotal, drawer,
    netProfit: goodsProfit - spentTotal + drawer.total,
    top: topProductsBetween(db, from, to),
  };
}

/** What the goods in stock are worth now (at average cost). Below-zero stock counts as 0. */
export function stockValue(db: Db): Qepik {
  const ing = one<{ v: number }>(db, 'SELECT coalesce(sum(max(stock_qty, 0) * cost_per_1000), 0) AS v FROM ingredients')!.v;
  const prod = one<{ v: number }>(db, 'SELECT coalesce(sum(max(stock_qty, 0) * unit_cost), 0) AS v FROM products WHERE track_stock = 1')!.v;
  return Math.round(ing / 1000) + prod;
}

// ══ Period report: several months together ══════════════════

/** One month of a period (one line of the table) */
export interface PeriodMonth {
  month: string;
  orders: number;
  revenue: Qepik;
  cash: Qepik;
  card: Qepik;
  cost: Qepik;
  grossProfit: Qepik;
  losses: Qepik;
  goodsProfit: Qepik;
  spent: Qepik;
  /** Missing (−) or extra (+) money at shift close */
  drawer: Qepik;
  netProfit: Qepik;
}

export interface PeriodReport {
  from: string;
  to: string;
  months: PeriodMonth[];
  /** All months added up */
  total: Omit<PeriodMonth, 'month'>;
  average: Qepik;
  /** Losses of the whole period by kind */
  losses: MonthReport['losses'];
  /** Expenses of the whole period by kind, biggest first */
  spent: { category: string; total: Qepik }[];
}

/** "2026-08" … "2026-11" (both included), each month exactly as the Monthly report counts it. */
export function periodReport(db: Db, from: string, to: string): PeriodReport {
  const months: PeriodMonth[] = [];
  const losses = { waste: 0, count: 0, staff: 0, treats: 0, total: 0 };
  const spent = new Map<string, number>();
  for (let m = from; m <= to; m = shiftMonth(m, 1)) {
    const r = monthReport(db, m);
    months.push({
      month: m, orders: r.orders, revenue: r.totals.revenue,
      cash: r.days.reduce((t, d) => t + d.cash, 0), card: r.days.reduce((t, d) => t + d.card, 0),
      cost: r.totals.cost, grossProfit: r.totals.grossProfit, losses: r.losses.total,
      goodsProfit: r.goodsProfit, spent: r.spentTotal, drawer: r.drawer.total, netProfit: r.netProfit,
    });
    for (const k of ['waste', 'count', 'staff', 'treats', 'total'] as const) losses[k] += r.losses[k];
    for (const s of r.spent) spent.set(s.category, (spent.get(s.category) ?? 0) + s.total);
  }
  const total = months.reduce((t, m) => {
    for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += m[k];
    return t;
  }, { orders: 0, revenue: 0, cash: 0, card: 0, cost: 0, grossProfit: 0, losses: 0, goodsProfit: 0, spent: 0, drawer: 0, netProfit: 0 });
  return {
    from, to, months: months.reverse(), total,
    average: total.orders ? Math.round(total.revenue / total.orders) : 0,
    losses,
    spent: [...spent].map(([category, t]) => ({ category, total: t })).sort((a, b) => b.total - a.total),
  };
}
