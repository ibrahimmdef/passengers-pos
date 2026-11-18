// ─────────────────────────────────────────────────────────────
// SHIFTS (smena)
//
//   • Selling needs an open shift. Only one shift is open at a time.
//   • Opening: the cash already in the drawer (the float) is written down.
//   • Cashiers may change during a shift; each order records who closed it.
//   • Closing: expected cash = opening cash + cash sales of the shift.
//     The cashier counts the drawer; the difference is saved.
//   • A shift can't close while a table still has an open order.
//   • The summary (Z report) counts paid orders only as sales;
//     staff use and cancellations are listed separately.
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import type { Qepik } from './types.ts';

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
}

const SHIFT_SELECT = `
  SELECT s.*, uo.name AS opened_by_name, uc.name AS closed_by_name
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
    return getShift(db, id);
  });
}

export interface ShiftSummary {
  shift: Shift;
  /** Paid orders */
  orders: number;
  revenue: Qepik;
  cash: Qepik;
  card: Qepik;
  /** opening cash + cash sales */
  expectedCash: Qepik;
  staffOrders: number;
  staffItems: number;
  voidOrders: number;
  voidValue: Qepik;
  /** Tables still open in this shift (block closing) */
  openOrders: number;
  /** Paid orders per person who took the payment */
  byCashier: { name: string; orders: number; revenue: Qepik }[];
}

/** Z report: everything that happened in a shift. */
export function shiftSummary(db: Db, shiftId: number): ShiftSummary {
  const shift = getShift(db, shiftId);
  const paid = one<{ orders: number; revenue: number; cash: number; card: number }>(db, `
    SELECT count(*) AS orders, coalesce(sum(total), 0) AS revenue,
      coalesce(sum(CASE WHEN payment_method = 'cash' THEN total END), 0) AS cash,
      coalesce(sum(CASE WHEN payment_method = 'card' THEN total END), 0) AS card
    FROM orders WHERE shift_id = ? AND status = 'paid'`, shiftId)!;
  const staff = one<{ orders: number; items: number }>(db, `
    SELECT count(DISTINCT o.id) AS orders, coalesce(sum(oi.qty), 0) AS items
    FROM orders o JOIN order_items oi ON oi.order_id = o.id
    WHERE o.shift_id = ? AND o.status = 'staff'`, shiftId)!;
  const voided = one<{ orders: number; value: number }>(db,
    "SELECT count(*) AS orders, coalesce(sum(total), 0) AS value FROM orders WHERE shift_id = ? AND status = 'void'", shiftId)!;
  const open = one<{ n: number }>(db, "SELECT count(*) AS n FROM orders WHERE status = 'open' AND (shift_id = ? OR shift_id IS NULL)", shiftId)!.n;
  const byCashier = all<{ name: string; orders: number; revenue: number }>(db, `
    SELECT coalesce(u.name, '—') AS name, count(*) AS orders, sum(o.total) AS revenue
    FROM orders o LEFT JOIN users u ON u.id = o.closed_by
    WHERE o.shift_id = ? AND o.status = 'paid'
    GROUP BY o.closed_by ORDER BY revenue DESC`, shiftId);

  return {
    shift,
    ...paid,
    expectedCash: shift.opening_cash + paid.cash,
    staffOrders: staff.orders,
    staffItems: staff.items,
    voidOrders: voided.orders,
    voidValue: voided.value,
    openOrders: open,
    byCashier,
  };
}

/** Closes the current shift with the counted cash. Returns the closed shift. */
export function closeShift(db: Db, userId: number, countedCash: Qepik, note: string): Shift {
  if (!Number.isInteger(countedCash) || countedCash < 0) throw new UserError('Enter the cash you counted, for example 245.50.');
  return tx(db, () => {
    const shift = currentShift(db);
    if (!shift) throw new UserError('No shift is open.');
    const summary = shiftSummary(db, shift.id);
    if (summary.openOrders > 0) {
      throw new UserError(`${summary.openOrders} ${summary.openOrders === 1 ? 'table is' : 'tables are'} still open. Pay or cancel ${summary.openOrders === 1 ? 'it' : 'them'} first.`);
    }
    run(db, `
      UPDATE shifts SET closed_at = datetime('now', 'localtime'), closed_by = ?, expected_cash = ?, counted_cash = ?, note = ?
      WHERE id = ?`, userId, summary.expectedCash, countedCash, note.trim() || null, shift.id);
    return getShift(db, shift.id);
  });
}
