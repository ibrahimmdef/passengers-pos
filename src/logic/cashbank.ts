// ─────────────────────────────────────────────────────────────
// CASH AND BANK (ERP → Cash & bank): how much money we have, and where.
//
//   Cash (drawer + safe, all paper money of the café):
//     + cash part of paid orders
//     + drawer differences at shift close (counted − expected; a shortage is −)
//     − expenses paid from the drawer (POS Cash out) or in cash (ERP)
//     ± money moves (cash)
//   Bank:
//     + card part of paid orders
//     − expenses paid by bank
//     ± money moves (bank)
//   Money moves (money_moves) are what is neither a sale nor an expense:
//     count    — we counted the real balance; the difference is written down
//     transfer — cash → bank or bank → cash
//     owner    — the owner took money out or put money in (not an expense)
//     refund   — money given back for an order of a closed shift
//   Before writing a count difference we look for a likely mistake: an expense or an
//   order of the same amount booked on the other side (cash ↔ card / bank).
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import { DAY_ENDS_AT_HOUR, businessDate, azn, orderNo } from './money.ts';
import { categoryLabel } from './expenses.ts';
import type { Qepik } from './types.ts';

export type Account = 'cash' | 'bank';
export const ACCOUNT_LABEL: Record<Account, string> = { cash: 'Cash', bank: 'Bank' };

const isAccount = (a: string): a is Account => a === 'cash' || a === 'bank';
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);

/** One line of the money in / out of an account in a period */
export interface Flow {
  key: 'sales' | 'drawer' | 'expenses' | 'suppliers' | 'transfer' | 'owner' | 'refund' | 'count';
  label: string;
  amount: Qepik;
}

const FLOW_LABEL: Record<Flow['key'], string> = {
  sales: 'Sales', drawer: 'Drawer differences at shift close', expenses: 'Expenses',
  suppliers: 'Paid to suppliers', transfer: 'Transfers', owner: 'Owner took / put', refund: 'Refunds (closed shifts)',
  count: 'Count differences',
};

/** Money in and out of `account` between two working days (both included). */
export function flows(db: Db, account: Account, from: string, to: string): Flow[] {
  const col = account === 'cash' ? 'cash_amount' : 'card_amount';
  const sales = one<{ v: number }>(db,
    `SELECT coalesce(sum(${col}), 0) AS v FROM orders WHERE status = 'paid' AND business_date BETWEEN ? AND ?`, from, to)!.v;
  const drawer = account === 'cash' ? one<{ v: number }>(db, `
    SELECT coalesce(sum(counted_cash - expected_cash), 0) AS v FROM shifts
    WHERE closed_at IS NOT NULL AND counted_cash IS NOT NULL AND date(opened_at, '-${DAY_ENDS_AT_HOUR} hours') BETWEEN ? AND ?`, from, to)!.v : 0;
  const paidFrom = account === 'cash' ? "('drawer', 'cash')" : "('bank')";
  const spent = one<{ other: number; suppliers: number }>(db, `
    SELECT coalesce(sum(CASE WHEN category <> 'suppliers' THEN amount END), 0) AS other,
           coalesce(sum(CASE WHEN category = 'suppliers' THEN amount END), 0) AS suppliers
    FROM expenses WHERE paid_from IN ${paidFrom} AND date BETWEEN ? AND ?`, from, to)!;
  const moves = new Map(all<{ kind: Flow['key']; v: number }>(db,
    'SELECT kind, sum(amount) AS v FROM money_moves WHERE account = ? AND date BETWEEN ? AND ? GROUP BY kind', account, from, to)
    .map((r) => [r.kind, r.v]));
  const list: Flow[] = [
    { key: 'sales', label: FLOW_LABEL.sales, amount: sales },
    { key: 'drawer', label: FLOW_LABEL.drawer, amount: drawer },
    { key: 'expenses', label: FLOW_LABEL.expenses, amount: -spent.other },
    { key: 'suppliers', label: FLOW_LABEL.suppliers, amount: -spent.suppliers },
    ...(['transfer', 'owner', 'refund', 'count'] as const).map((k) => ({ key: k, label: FLOW_LABEL[k], amount: moves.get(k) ?? 0 })),
  ];
  return list.filter((f) => f.amount !== 0 || f.key === 'sales');
}

/** Balance of `account` at the end of working day `date` (everything up to and including it). */
export function balanceAt(db: Db, account: Account, date: string): Qepik {
  return flows(db, account, '0000-01-01', date).reduce((t, f) => t + f.amount, 0);
}

export interface MoneyMove {
  id: number;
  date: string;
  account: Account;
  amount: Qepik;
  kind: 'count' | 'transfer' | 'owner' | 'refund';
  note: string;
  pair_id: number | null;
  order_id: number | null;
  user_name: string | null;
}

/** Manual money moves of a month, newest first */
export function movesInMonth(db: Db, month: string): MoneyMove[] {
  return all<MoneyMove>(db, `
    SELECT m.id, m.date, m.account, m.amount, m.kind, m.note, m.pair_id, m.order_id, u.name AS user_name
    FROM money_moves m LEFT JOIN users u ON u.id = m.created_by
    WHERE substr(m.date, 1, 7) = ? ORDER BY m.date DESC, m.id DESC`, month);
}

function checkDate(date: string): void {
  if (!isDate(date)) throw new UserError('Choose a date.');
  if (date > businessDate()) throw new UserError('The date can’t be in the future.');
}

/** Cash → bank (or bank → cash). Two rows, linked. */
export function transfer(db: Db, from: string, amount: Qepik | null, date: string, note: string, userId: number | null): void {
  if (!isAccount(from)) throw new UserError('Choose where the money goes from.');
  if (amount === null || !Number.isInteger(amount) || amount <= 0) throw new UserError('Enter the amount, for example 500.00.');
  checkDate(date);
  const to: Account = from === 'cash' ? 'bank' : 'cash';
  tx(db, () => {
    const a = run(db, "INSERT INTO money_moves (date, account, amount, kind, note, created_by) VALUES (?, ?, ?, 'transfer', ?, ?)", date, from, -amount, note.trim(), userId).id;
    const b = run(db, "INSERT INTO money_moves (date, account, amount, kind, note, pair_id, created_by) VALUES (?, ?, ?, 'transfer', ?, ?, ?)", date, to, amount, note.trim(), a, userId).id;
    run(db, 'UPDATE money_moves SET pair_id = ? WHERE id = ?', b, a);
  });
}

/** The owner took money out (direction 'out') or put money in ('in'). Not an expense: profit does not change. */
export function ownerMove(db: Db, account: string, direction: string, amount: Qepik | null, date: string, note: string, userId: number | null): void {
  if (!isAccount(account)) throw new UserError('Choose cash or bank.');
  if (direction !== 'in' && direction !== 'out') throw new UserError('Choose: took out or put in.');
  if (amount === null || !Number.isInteger(amount) || amount <= 0) throw new UserError('Enter the amount, for example 500.00.');
  checkDate(date);
  run(db, "INSERT INTO money_moves (date, account, amount, kind, note, created_by) VALUES (?, ?, ?, 'owner', ?, ?)",
    date, account, direction === 'out' ? -amount : amount, note.trim(), userId);
}

/** A likely reason for a count difference */
export interface Hint {
  text: string;
  /** Where to fix it */
  href: string;
}

/**
 * We counted `actual` in `account` on `date`. Returns the difference against the books
 * and possible mistakes of the same amount booked on the other side (last 60 days).
 */
export function checkCount(db: Db, account: Account, actual: Qepik, date: string): { expected: Qepik; diff: Qepik; hints: Hint[] } {
  const expected = balanceAt(db, account, date);
  const diff = actual - expected;
  const hints: Hint[] = [];
  if (diff === 0) return { expected, diff, hints };
  const amount = Math.abs(diff);
  // more cash than the books (or less in the bank) → something paid by bank was booked as cash, or the other way
  const cashHigh = (account === 'cash') === (diff > 0);
  for (const e of all<{ id: number; date: string; category: string; note: string; paid_from: string }>(db, `
    SELECT id, date, category, note, paid_from FROM expenses
    WHERE amount = ? AND paid_from = ? AND date BETWEEN date(?, '-60 days') AND ? ORDER BY date DESC LIMIT 5`,
    amount, cashHigh ? 'cash' : 'bank', date, date)) {
    hints.push({
      text: `Expense ${azn(amount)} on ${e.date} (${categoryLabel(e.category)}${e.note ? ` · ${e.note}` : ''}) is booked as ${e.paid_from === 'cash' ? 'cash' : 'bank'} — was it paid ${e.paid_from === 'cash' ? 'by bank' : 'in cash'}?`,
      href: `/admin/expenses?month=${e.date.slice(0, 7)}#expense-${e.id}`,
    });
  }
  for (const o of all<{ id: number; business_date: string; day_no: number }>(db, `
    SELECT id, business_date, day_no FROM orders
    WHERE status = 'paid' AND ${cashHigh ? 'card_amount' : 'cash_amount'} = ? AND ${cashHigh ? 'cash_amount' : 'card_amount'} = 0
      AND business_date BETWEEN date(?, '-60 days') AND ? ORDER BY business_date DESC LIMIT 5`, amount, date, date)) {
    hints.push({
      text: `Order ${orderNo(o.day_no)} on ${o.business_date} (${azn(amount)}) is booked as ${cashHigh ? 'card' : 'cash'} — was it paid ${cashHigh ? 'in cash' : 'by card'}?`,
      href: `/admin/orders/${o.id}`,
    });
  }
  return { expected, diff, hints };
}

/** Writes the count difference down so the balance matches what we counted. Returns the difference. */
export function recordCount(db: Db, account: string, actual: Qepik | null, date: string, userId: number | null): Qepik {
  if (!isAccount(account)) throw new UserError('Choose cash or bank.');
  if (actual === null || !Number.isInteger(actual)) throw new UserError('Enter what you counted, for example 1250.00.');
  checkDate(date);
  return tx(db, () => {
    const { diff, expected } = checkCount(db, account, actual, date);
    if (diff !== 0) {
      run(db, "INSERT INTO money_moves (date, account, amount, kind, note, created_by) VALUES (?, ?, ?, 'count', ?, ?)",
        date, account, diff, `Counted ${azn(actual)}, books said ${azn(expected)}`, userId);
    }
    return diff;
  });
}

/** Removes a mistaken count / transfer / owner move (a transfer with its other half). Refunds are undone on the order. */
export function removeMove(db: Db, id: number): void {
  tx(db, () => {
    const m = one<{ kind: string; pair_id: number | null }>(db, 'SELECT kind, pair_id FROM money_moves WHERE id = ?', id);
    if (!m) throw new UserError('Not found.');
    if (m.kind === 'refund') throw new UserError('A refund belongs to its order and stays.');
    run(db, 'DELETE FROM money_moves WHERE id = ? OR id = ?', id, m.pair_id ?? -1);
  });
}
