// ─────────────────────────────────────────────────────────────
// MONTHLY PAYMENTS (ERP → Expenses): salaries and fixed bills
//
//   • kind 'salary': a person with a monthly salary (they don't need a POS login).
//   • kind 'bill':   a fixed bill that comes every month — rent, utilities, internet …
//   • The list is only a plan. Nothing is spent until you press "Pay": then it is
//     written down as an expense (category 'salaries' or 'bills') on that day,
//     and only then it is money out (monthly report).
//   • For a month we show: amount, paid so far, and what is left to pay.
//     A bill is settled by its payment even if the amount differs (utilities change
//     every month); a salary can be paid in parts (advance + the rest).
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import { addExpense } from './expenses.ts';
import type { Qepik } from './types.ts';

export type PaymentKind = 'salary' | 'bill';

export interface PayrollPerson {
  id: number;
  name: string;
  kind: PaymentKind;
  /** Salary per month */
  monthly: Qepik;
  active: number;
  /** Paid in the chosen month */
  paid: Qepik;
  /** monthly − paid (0 when paid in full or more; a bill with any payment this month = 0) */
  left: Qepik;
}

/** Everyone on the payroll with what they got in `month` ("2026-11"). Hidden people show only if paid that month. */
export function payrollForMonth(db: Db, month: string): PayrollPerson[] {
  return all<Omit<PayrollPerson, 'left'>>(db, `
    SELECT p.id, p.name, p.kind, p.monthly, p.active,
      coalesce((SELECT sum(amount) FROM expenses e WHERE e.payroll_id = p.id AND substr(e.date, 1, 7) = ?), 0) AS paid
    FROM payroll p ORDER BY p.active DESC, p.kind = 'salary', p.name`, month)
    .filter((p) => p.active || p.paid > 0)
    .map((p) => ({ ...p, left: p.kind === 'bill' && p.paid > 0 ? 0 : Math.max(0, p.monthly - p.paid) }));
}

/** Adds a monthly payment (id = null) or changes its name / monthly amount. `kind` is used only when adding. */
export function savePerson(db: Db, id: number | null, name: string, monthly: Qepik | null, kind: PaymentKind = 'salary'): number {
  const clean = name.trim();
  if (!clean) throw new UserError(kind === 'bill' ? 'Write what the bill is, for example Rent.' : 'Enter a name.');
  if (monthly === null || monthly < 0) throw new UserError('Enter the amount per month, for example 800.');
  if (kind !== 'salary' && kind !== 'bill') throw new UserError('Choose Salary or Bill.');
  return tx(db, () => {
    const clash = one<{ id: number }>(db, 'SELECT id FROM payroll WHERE name = ? AND id IS NOT ?', clean, id);
    if (clash) throw new UserError(`${clean} is already on the list.`);
    if (id === null) return run(db, 'INSERT INTO payroll (name, monthly, kind) VALUES (?, ?, ?)', clean, monthly, kind).id;
    getPerson(db, id);
    run(db, 'UPDATE payroll SET name = ?, monthly = ?, active = 1 WHERE id = ?', clean, monthly, id);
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

/** We paid (part of) a salary or a bill. Written down as an expense on that date. */
export function paySalary(db: Db, id: number, amount: Qepik | null, paidFrom: string, date: string, note: string, userId: number | null): number {
  return tx(db, () => {
    const p = getPerson(db, id);
    return addExpense(db, { date, amount, category: p.kind === 'bill' ? 'bills' : 'salaries', note, paidFrom, payrollId: id }, userId);
  });
}
