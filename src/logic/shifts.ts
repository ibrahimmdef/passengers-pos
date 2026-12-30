// ─────────────────────────────────────────────────────────────
// SHIFTS (smena)
//
//   • Selling needs an open shift. Only one shift is open at a time.
//   • Opening: the cash already in the drawer (the float) is written down.
//   • Cashiers may change during a shift; each order records who closed it.
//   • Closing: expected cash = opening cash + cash sales − cash taken out
//     (POS "Cash out", e.g. milk bought with drawer cash; see expenses.ts).
//     The cashier counts the drawer; the difference is saved.
//   • Open tables are never lost: when the next shift opens they move into it.
//   • Hand over = close this shift and open the next one for another person
//     in one step; the counted cash becomes their starting cash and the open
//     tables become theirs.
//   • The summary (Z report) counts paid orders only as sales;
//     staff use and cancellations are listed separately.
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import type { Qepik } from './types.ts';
import { businessDate, DAY_ENDS_AT_HOUR } from './money.ts';

export interface Shift {
  id: number;
  opened_at: string;
  opened_by: number;
  opened_by_name: string;
  opening_cash: Qepik;
  closed_at: string | null;
  closed_by: number | null;
  closed_by_name: string | null;
  expected_cash: Qepik | null;
  counted_cash: Qepik | null;
  note: string | null;
  /** Working day the shift belongs to (the day ends at 02:00): "2026-11-18" */
  work_day: string;
  /** 1 = first shift of that working day, 2 = second … */
  shift_no: number;
}

const SHIFT_SELECT = `
  SELECT s.*, uo.name AS opened_by_name, uc.name AS closed_by_name,
    date(s.opened_at, '-${DAY_ENDS_AT_HOUR} hours') AS work_day,
    (SELECT count(*) FROM shifts s2
      WHERE date(s2.opened_at, '-${DAY_ENDS_AT_HOUR} hours') = date(s.opened_at, '-${DAY_ENDS_AT_HOUR} hours') AND s2.id <= s.id) AS shift_no
  FROM shifts s
  JOIN users uo ON uo.id = s.opened_by
  LEFT JOIN users uc ON uc.id = s.closed_by`;

export function currentShift(db: Db): Shift | null {
  return one<Shift>(db, `${SHIFT_SELECT} WHERE s.closed_at IS NULL`) ?? null;
}

export function getShift(db: Db, id: number): Shift {
  const shift = one<Shift>(db, `${SHIFT_SELECT} WHERE s.id = ?`, id);
  if (!shift) throw new UserError('Shift not found.');
  return shift;
}

export function listShifts(db: Db, limit = 60): Shift[] {
  return all<Shift>(db, `${SHIFT_SELECT} ORDER BY s.id DESC LIMIT ?`, limit);
}

export function openShift(db: Db, userId: number, openingCash: Qepik): Shift {
  if (!Number.isInteger(openingCash) || openingCash < 0) throw new UserError('Enter the cash in the drawer, for example 50.00.');
  return tx(db, () => {
    if (currentShift(db)) throw new UserError('A shift is already open.');
    const id = run(db, 'INSERT INTO shifts (opened_by, opening_cash) VALUES (?, ?)', userId, openingCash).id;
    // tables left open by the previous shift continue in this one
    run(db, "UPDATE orders SET shift_id = ? WHERE status = 'open'", id);
    return getShift(db, id);
  });
}

/** One shift's drawer: what the last shift left, what this one started with, what it ended with. */
export interface DrawerRow {
  id: number;
  work_day: string;
  shift_no: number;
  opened_at: string;
  closed_at: string | null;
  opened_by_name: string;
  closed_by_name: string | null;
  /** Cash the shift before ended with (counted, or what should have been there); null = first shift ever */
  left: Qepik | null;
  /** false = the shift before was not counted, `left` is what should have been there */
  leftCounted: boolean;
  opening: Qepik;
  /** opening − left: money put in (+) or taken out (−) while no shift was open */
  between: Qepik | null;
  cashSales: Qepik;
  cashOut: Qepik;
  /** opening + cash sales − cash out */
  expected: Qepik;
  counted: Qepik | null;
  /** counted − expected: missing (−) or extra (+) in the shift itself; null = open or not counted */
  during: Qepik | null;
}

/**
 * How the drawer money moved from shift to shift in a month ('2026-11') or on one day ('2026-11-18'), newest first.
 * For information: money moved between shifts (`between`) never changes the profit;
 * what was missing or extra in a counted shift (`during`) does (drawerDifference).
 */
export function drawerHistory(db: Db, period: string): DrawerRow[] {
  const cash = new Map(all<{ id: number; v: number }>(db,
    "SELECT shift_id AS id, sum(cash_amount) AS v FROM orders WHERE status = 'paid' AND shift_id IS NOT NULL GROUP BY shift_id").map((r) => [r.id, r.v]));
  const out = new Map(all<{ id: number; v: number }>(db,
    "SELECT shift_id AS id, sum(amount) AS v FROM expenses WHERE paid_from = 'drawer' AND shift_id IS NOT NULL GROUP BY shift_id").map((r) => [r.id, r.v]));
  let before: DrawerRow | null = null;
  const rows: DrawerRow[] = [];
  for (const s of all<Shift>(db, `${SHIFT_SELECT} ORDER BY s.id`)) {
    const cashSales = cash.get(s.id) ?? 0;
    const cashOut = out.get(s.id) ?? 0;
    const expected = s.expected_cash ?? s.opening_cash + cashSales - cashOut;
    const left: Qepik | null = before ? before.counted ?? before.expected : null;
    const row: DrawerRow = {
      id: s.id, work_day: s.work_day, shift_no: s.shift_no, opened_at: s.opened_at, closed_at: s.closed_at,
      opened_by_name: s.opened_by_name, closed_by_name: s.closed_by_name,
      left, leftCounted: before !== null && before.counted !== null,
      opening: s.opening_cash, between: left === null ? null : s.opening_cash - left,
      cashSales, cashOut, expected, counted: s.counted_cash,
      during: s.counted_cash === null ? null : s.counted_cash - expected,
    };
    if (s.work_day.startsWith(period)) rows.push(row);
    before = row;
  }
  return rows.reverse();
}

/**
 * Drawer differences at shift close between two working days: counted − expected.
 * Missing money is −, extra is +. Open shifts and shifts nobody counted are left out.
 * It is part of the month's net profit and of the cash balance.
 */
export function drawerDifference(db: Db, from: string, to: string): { missing: Qepik; extra: Qepik; total: Qepik } {
  const d = one<{ missing: number; extra: number }>(db, `
    SELECT coalesce(sum(max(expected_cash - counted_cash, 0)), 0) AS missing, coalesce(sum(max(counted_cash - expected_cash, 0)), 0) AS extra
    FROM shifts WHERE closed_at IS NOT NULL AND counted_cash IS NOT NULL AND date(opened_at, '-${DAY_ENDS_AT_HOUR} hours') BETWEEN ? AND ?`, from, to)!;
  return { ...d, total: d.extra - d.missing };
}

export interface ShiftSummary {
  shift: Shift;
  /** Paid orders */
  orders: number;
  revenue: Qepik;
  cash: Qepik;
  card: Qepik;
  /** Discounts given in the shift (already taken off the sales) */
  discount: Qepik;
  discountOrders: number;
  /** Treats ("ikram") given to guests: pieces and their cost */
  treatItems: number;
  treatCost: Qepik;
  /** Cash taken from the drawer for expenses (POS "Cash out") */
  cashOut: Qepik;
  cashOutCount: number;
  /** opening cash + cash sales − cash out */
  expectedCash: Qepik;
  staffOrders: number;
  staffItems: number;
  voidOrders: number;
  voidValue: Qepik;
  /** Paid orders refunded in ERP: how many, money given back, of it in cash (already out of the drawer) */
  refunds: number;
  refundValue: Qepik;
  refundCash: Qepik;
  /** Tables still open in this shift — they move to the next shift */
  openOrders: number;
  /** Total of those open tables */
  openValue: Qepik;
  /** Paid orders per person who took the payment */
  byCashier: { name: string; orders: number; revenue: Qepik }[];
}

/** Z report: everything that happened in a shift. */
export function shiftSummary(db: Db, shiftId: number): ShiftSummary {
  const shift = getShift(db, shiftId);
  const paid = one<{ orders: number; revenue: number; cash: number; card: number; discount: number; discountOrders: number }>(db, `
    SELECT count(*) AS orders, coalesce(sum(total), 0) AS revenue,
      coalesce(sum(cash_amount), 0) AS cash,
      coalesce(sum(card_amount), 0) AS card,
      coalesce(sum(discount), 0) AS discount,
      count(CASE WHEN discount > 0 THEN 1 END) AS discountOrders
    FROM orders WHERE shift_id = ? AND status = 'paid'`, shiftId)!;
  const treats = one<{ items: number; cost: number }>(db, `
    SELECT coalesce(sum(oi.treat_qty), 0) AS items, coalesce(sum(oi.treat_qty * coalesce(oi.unit_cost, 0)), 0) AS cost
    FROM orders o JOIN order_items oi ON oi.order_id = o.id
    WHERE o.shift_id = ? AND o.status = 'paid'`, shiftId)!;
  const staff = one<{ orders: number; items: number }>(db, `
    SELECT count(DISTINCT o.id) AS orders, coalesce(sum(oi.qty), 0) AS items
    FROM orders o JOIN order_items oi ON oi.order_id = o.id
    WHERE o.shift_id = ? AND o.status = 'staff'`, shiftId)!;
  const voided = one<{ orders: number; value: number }>(db,
    "SELECT count(*) AS orders, coalesce(sum(total), 0) AS value FROM orders WHERE shift_id = ? AND status = 'void'", shiftId)!;
  const refunds = one<{ n: number; value: number; cash: number }>(db,
    "SELECT count(*) AS n, coalesce(sum(refunded_amount), 0) AS value, coalesce(sum(refunded_cash), 0) AS cash FROM orders WHERE shift_id = ? AND refunded_at IS NOT NULL", shiftId)!;
  const open = one<{ n: number; value: number }>(db,
    "SELECT count(*) AS n, coalesce(sum(total), 0) AS value FROM orders WHERE status = 'open' AND (shift_id = ? OR shift_id IS NULL)", shiftId)!;
  const out = one<{ total: number; n: number }>(db,
    "SELECT coalesce(sum(amount), 0) AS total, count(*) AS n FROM expenses WHERE shift_id = ? AND paid_from = 'drawer'", shiftId)!;
  const byCashier = all<{ name: string; orders: number; revenue: number }>(db, `
    SELECT coalesce(u.name, '—') AS name, count(*) AS orders, sum(o.total) AS revenue
    FROM orders o LEFT JOIN users u ON u.id = o.closed_by
    WHERE o.shift_id = ? AND o.status = 'paid'
    GROUP BY o.closed_by ORDER BY revenue DESC`, shiftId);

  return {
    shift,
    ...paid,
    treatItems: treats.items,
    treatCost: treats.cost,
    cashOut: out.total,
    cashOutCount: out.n,
    expectedCash: shift.opening_cash + paid.cash - out.total,
    staffOrders: staff.orders,
    staffItems: staff.items,
    voidOrders: voided.orders,
    voidValue: voided.value,
    refunds: refunds.n,
    refundValue: refunds.value,
    refundCash: refunds.cash,
    openOrders: open.n,
    openValue: open.value,
    byCashier,
  };
}

/** A closed shift's expected cash, worked out again after an order of it changed. */
export function refreshClosedShift(db: Db, shiftId: number | null): void {
  if (!shiftId || !getShift(db, shiftId).closed_at) return;
  run(db, 'UPDATE shifts SET expected_cash = ? WHERE id = ?', shiftSummary(db, shiftId).expectedCash, shiftId);
}

/** Closes the current shift with the counted cash. Open tables wait for the next shift. Returns the closed shift. */
export function closeShift(db: Db, userId: number, countedCash: Qepik, note: string): Shift {
  if (!Number.isInteger(countedCash) || countedCash < 0) throw new UserError('Enter the cash you counted, for example 245.50.');
  return tx(db, () => {
    const shift = currentShift(db);
    if (!shift) throw new UserError('No shift is open.');
    const summary = shiftSummary(db, shift.id);
    run(db, `
      UPDATE shifts SET closed_at = datetime('now', 'localtime'), closed_by = ?, expected_cash = ?, counted_cash = ?, note = ?
      WHERE id = ?`, userId, summary.expectedCash, countedCash, note.trim() || null, shift.id);
    return getShift(db, shift.id);
  });
}

/**
 * Hand over: close this shift and open the next one for `toUserId` in one step.
 * The counted cash becomes the next shift's starting cash; open tables become theirs.
 * (The route checks the next person's PIN before calling this.)
 */
export function handOver(db: Db, fromUserId: number, toUserId: number, countedCash: Qepik, note: string): { closed: Shift; opened: Shift } {
  if (fromUserId === toUserId) throw new UserError('Choose the person who takes over.');
  return tx(db, () => {
    const closed = closeShift(db, fromUserId, countedCash, note);
    const opened = openShift(db, toUserId, countedCash);
    run(db, "UPDATE orders SET user_id = ? WHERE status = 'open'", toUserId);
    return { closed, opened };
  });
}

/**
 * The working day ends at 02:00. A shift still open after that (nobody closed it)
 * is closed by itself at 02:00, so it stays in that day's reports. Its cash was not
 * counted (counted = empty). Open tables wait for the next shift as usual.
 * Called every minute by the server and when it starts. Returns the closed shift, or null.
 */
export function closeOverdueShift(db: Db, now: Date = new Date()): Shift | null {
  return tx(db, () => {
    const shift = currentShift(db);
    if (!shift) return null;
    const day = one<{ day: string }>(db, `SELECT date(?, '-${DAY_ENDS_AT_HOUR} hours') AS day`, shift.opened_at)!.day;
    if (day >= businessDate(now)) return null;
    const summary = shiftSummary(db, shift.id);
    run(db, `
      UPDATE shifts SET closed_at = date(?, '+1 day') || ' 0${DAY_ENDS_AT_HOUR}:00:00', closed_by = NULL,
        expected_cash = ?, counted_cash = NULL, note = 'Closed by itself at 0${DAY_ENDS_AT_HOUR}:00 — cash not counted'
      WHERE id = ?`, day, summary.expectedCash, shift.id);
    return getShift(db, shift.id);
  });
}
