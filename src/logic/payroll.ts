// ─────────────────────────────────────────────────────────────
// MONTHLY PAYMENTS (ERP → Expenses): salaries and fixed bills
//
//   • kind 'salary': a person with a monthly salary (they don't need a POS login).
//   • kind 'bill':   a fixed bill that comes every month — rent, utilities, internet …
//   • The list is only a plan. Nothing is spent until you press "Pay": then it is
//     written down as an expense (category 'salaries' or 'bills') on that day,
//     and only then it is money out (monthly report).
//   • The amount can change (a raise): the new amount counts from the month it was
//     changed in; earlier months keep the old one (payroll_amounts).
//   • "Pay" takes a date, so a late payment can still go into last month.
//   • For a month we show: amount, paid so far, and what is left to pay.
//     A bill is settled by its payment even if the amount differs (utilities change
//     every month); a salary can be paid in parts (advance + the rest).
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import { addExpense, AMOUNT_IN_MONTH, PAID_IN_MONTH } from './expenses.ts';
import { businessDate } from './money.ts';
import type { Qepik } from './types.ts';

export type PaymentKind = 'salary' | 'bill';

export interface PayrollPerson {
  id: number;
  name: string;
  kind: PaymentKind;
  /** Amount per month (in the chosen month) */
  monthly: Qepik;
  active: number;
  /** Paid in the chosen month */
  paid: Qepik;
  /** monthly − paid (0 when paid in full or more; a bill with any payment this month = 0) */
  left: Qepik;
}

/** Every monthly payment with its amount and what was paid in `month` ("2026-11").
 *  Shown when it was on the list that month, or when something was paid. */
export function payrollForMonth(db: Db, month: string): PayrollPerson[] {
  return all<Omit<PayrollPerson, 'left'>>(db, `
    SELECT p.id, p.name, p.kind, p.active, ${AMOUNT_IN_MONTH} AS monthly, ${PAID_IN_MONTH} AS paid
    FROM payroll p ORDER BY p.active DESC, p.kind = 'salary', p.name`, month, month)
    .filter((p) => (p.active && p.monthly > 0) || p.paid > 0)
    .map((p) => ({ ...p, left: !p.active || (p.kind === 'bill' && p.paid > 0) ? 0 : Math.max(0, p.monthly - p.paid) }));
}

/** Adds a monthly payment (id = null) or changes its name / amount. A new amount counts from this month on.
 *  `kind` is used only when adding. */
export function savePerson(db: Db, id: number | null, name: string, monthly: Qepik | null, kind: PaymentKind = 'salary'): number {
  const clean = name.trim();
  if (!clean) throw new UserError(kind === 'bill' ? 'Write what the bill is, for example Rent.' : 'Enter a name.');
  if (monthly === null || monthly < 0) throw new UserError('Enter the amount per month, for example 800.');
  if (kind !== 'salary' && kind !== 'bill') throw new UserError('Choose Salary or Bill.');
  const month = businessDate().slice(0, 7);
  return tx(db, () => {
    const clash = one<{ id: number }>(db, 'SELECT id FROM payroll WHERE name = ? AND id IS NOT ?', clean, id);
    if (clash) throw new UserError(`${clean} is already on the list.`);
    if (id === null) {
      const newId = run(db, 'INSERT INTO payroll (name, monthly, kind) VALUES (?, ?, ?)', clean, monthly, kind).id;
      run(db, 'INSERT INTO payroll_amounts (payroll_id, from_month, monthly) VALUES (?, ?, ?)', newId, month, monthly);
      return newId;
    }
    getPerson(db, id);
    run(db, 'UPDATE payroll SET name = ?, monthly = ?, active = 1 WHERE id = ?', clean, monthly, id);
    const now = one<{ monthly: number }>(db, `SELECT ${AMOUNT_IN_MONTH} AS monthly FROM payroll p WHERE p.id = ?`, month, id)!.monthly;
    if (now !== monthly) {
      run(db, `INSERT INTO payroll_amounts (payroll_id, from_month, monthly) VALUES (?, ?, ?)
        ON CONFLICT (payroll_id, from_month) DO UPDATE SET monthly = excluded.monthly`, id, month, monthly);
    }
    return id;
  });
}

/** Takes someone off the list (old payments stay). */
export function removePerson(db: Db, id: number): void {
  getPerson(db, id);
  run(db, 'UPDATE payroll SET active = 0 WHERE id = ?', id);
}

function getPerson(db: Db, id: number): { id: number; name: string; kind: PaymentKind } {
  const p = one<{ id: number; name: string; kind: PaymentKind }>(db, 'SELECT id, name, kind FROM payroll WHERE id = ?', id);
  if (!p) throw new UserError('Not found on the monthly payments list.');
  return p;
}

/** We paid (part of) a salary or a bill. Written down as an expense on that date (it counts in that date's month). */
export function paySalary(db: Db, id: number, amount: Qepik | null, paidFrom: string, date: string, note: string, userId: number | null): number {
  return tx(db, () => {
    const p = getPerson(db, id);
    return addExpense(db, { date, amount, category: p.kind === 'bill' ? 'bills' : 'salaries', note, paidFrom, payrollId: id }, userId);
  });
}
