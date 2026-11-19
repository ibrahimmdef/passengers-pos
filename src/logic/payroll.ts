// ─────────────────────────────────────────────────────────────
// SALARIES (ERP → Expenses → Salaries)
//
//   • Each person on the payroll has a monthly salary (they don't need a POS login).
//   • When you give them money, it is written down as an expense
//     (category 'salaries'), so it counts on the day it was paid.
//   • For a month we show: salary, paid so far, and what is left to pay.
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import { addExpense } from './expenses.ts';
import type { Qepik } from './types.ts';

export interface PayrollPerson {
  id: number;
  name: string;
  /** Salary per month */
  monthly: Qepik;
  active: number;
  /** Paid in the chosen month */
  paid: Qepik;
  /** monthly − paid (0 when paid in full or more) */
  left: Qepik;
}

/** Everyone on the payroll with what they got in `month` ("2026-11"). Hidden people show only if paid that month. */
export function payrollForMonth(db: Db, month: string): PayrollPerson[] {
  return all<Omit<PayrollPerson, 'left'>>(db, `
    SELECT p.id, p.name, p.monthly, p.active,
      coalesce((SELECT sum(amount) FROM expenses e WHERE e.payroll_id = p.id AND substr(e.date, 1, 7) = ?), 0) AS paid
    FROM payroll p ORDER BY p.active DESC, p.name`, month)
    .filter((p) => p.active || p.paid > 0)
    .map((p) => ({ ...p, left: Math.max(0, p.monthly - p.paid) }));
}

/** Adds a person (id = null) or changes their name / monthly salary. */
export function savePerson(db: Db, id: number | null, name: string, monthly: Qepik | null): number {
  const clean = name.trim();
  if (!clean) throw new UserError('Enter a name.');
  if (monthly === null || monthly < 0) throw new UserError('Enter the monthly salary, for example 800.');
  return tx(db, () => {
    const clash = one<{ id: number }>(db, 'SELECT id FROM payroll WHERE name = ? AND id IS NOT ?', clean, id);
    if (clash) throw new UserError(`${clean} is already on the list.`);
    if (id === null) return run(db, 'INSERT INTO payroll (name, monthly) VALUES (?, ?)', clean, monthly).id;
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

function getPerson(db: Db, id: number): { id: number; name: string } {
  const p = one<{ id: number; name: string }>(db, 'SELECT id, name FROM payroll WHERE id = ?', id);
  if (!p) throw new UserError('Person not found.');
  return p;
}

/** We gave a person (part of) their salary. Written down as an expense on that date. */
export function paySalary(db: Db, id: number, amount: Qepik | null, paidFrom: string, date: string, note: string, userId: number | null): number {
  return tx(db, () => {
    getPerson(db, id);
    return addExpense(db, { date, amount, category: 'salaries', note, paidFrom, payrollId: id }, userId);
  });
}
