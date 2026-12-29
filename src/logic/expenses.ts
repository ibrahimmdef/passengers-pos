// ─────────────────────────────────────────────────────────────
// EXPENSES: money that left the café
//
//   • POS "Cash out": a cashier takes cash from the drawer (e.g. milk ran out).
//     It is linked to the open shift and lowers the expected cash at closing.
//     It can also be a salary (choose the person) or a payment to a supplier (choose who):
//     a supplier payment lowers what we owe and is not a cost in the profit.
//     Forgotten? An admin adds it to the closed shift (ERP → Shifts → the shift): the cash
//     that should have been there is worked out again, so the missing money goes away.
//   • ERP → Expenses: market shopping, repairs, extra, other … written down when paid,
//     in cash or by bank (does not touch the POS drawer).
//   • Monthly payments (payroll.ts: salaries and fixed bills like rent) and supplier
//     payments (suppliers.ts) are expenses too — written down when actually paid.
//   • Expense types: Market, Repairs, Extra, Other + your own types (expense_types table;
//     the type's name is stored in expenses.category). Same choices on the POS and in the ERP.
//   • The month (1st to the last day) shows money in (paid sales) and money out
//     (these expenses). Daily profit / loss does NOT include them.
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import { businessDate } from './money.ts';
import { GETS_SALARY } from './auth.ts';
import { currentShift, getShift, refreshClosedShift, drawerDifference } from './shifts.ts';
import type { Qepik } from './types.ts';

/** drawer = POS "Cash out" (open shift), cash / bank = written down in the ERP */
export type PaidFrom = 'drawer' | 'cash' | 'bank';

export const paidFromText = (p: string): string => (p === 'drawer' ? 'POS drawer' : p === 'cash' ? 'Cash' : 'Bank');

/** Built-in categories. Your own expense types are stored by their name, so a category is any string. */
export type ExpenseCategory = 'supplies' | 'repairs' | 'extra' | 'other' | 'salaries' | 'bills' | 'suppliers' | 'rent' | 'utilities';

/** 'supplies' is shown as "Market". Rent / Utilities are only for old rows (write rent as Other: "Rent"). */
export const CATEGORIES: { id: ExpenseCategory; label: string }[] = [
  { id: 'supplies', label: 'Market' },
  { id: 'repairs', label: 'Repairs' },
  { id: 'extra', label: 'Extra' },
  { id: 'other', label: 'Other' },
  { id: 'salaries', label: 'Salaries' },
  { id: 'bills', label: 'Monthly bills' },
  { id: 'suppliers', label: 'Suppliers' },
  { id: 'rent', label: 'Rent' },
  { id: 'utilities', label: 'Utilities' },
];

/** Built-in types that can be chosen for a new expense */
export const EXPENSE_CHOICES: ExpenseCategory[] = ['supplies', 'repairs', 'extra', 'other'];

/** "Market" for 'supplies'; your own types (and bill names) show as they are */
export const categoryLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

export interface ExpenseType { id: number; name: string }

/** Your own expense types (shown after Market, Repairs, Extra, Other) */
export function listExpenseTypes(db: Db): ExpenseType[] {
  return all<ExpenseType>(db, 'SELECT id, name FROM expense_types WHERE active = 1 ORDER BY name');
}

/** Everything that can be chosen for a new expense, on the POS (Cash out) and in the ERP */
export function expenseChoices(db: Db): { id: string; label: string }[] {
  return [
    ...EXPENSE_CHOICES.map((id) => ({ id: id as string, label: categoryLabel(id) })),
    ...listExpenseTypes(db).map((t) => ({ id: t.name, label: t.name })),
  ];
}

/** Adds your own expense type, e.g. "Cleaning". */
export function addExpenseType(db: Db, name: string): void {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) throw new UserError('Write the name of the type, for example Cleaning.');
  if (clean.length > 40) throw new UserError('Keep the name short (40 letters at most).');
  if (CATEGORIES.some((c) => c.id.toLowerCase() === clean.toLowerCase() || c.label.toLowerCase() === clean.toLowerCase())) {
    throw new UserError(`“${clean}” already exists.`);
  }
  tx(db, () => {
    const old = one<{ id: number; active: number }>(db, 'SELECT id, active FROM expense_types WHERE name = ?', clean);
    if (old?.active) throw new UserError(`“${clean}” already exists.`);
    if (old) run(db, 'UPDATE expense_types SET active = 1 WHERE id = ?', old.id);
    else run(db, 'INSERT INTO expense_types (name) VALUES (?)', clean);
  });
}

/** Hides your own expense type from the choices. Expenses already written keep it. */
export function removeExpenseType(db: Db, id: number): void {
  const t = one<{ id: number }>(db, 'SELECT id FROM expense_types WHERE id = ?', id);
  if (!t) throw new UserError('Type not found.');
  run(db, 'UPDATE expense_types SET active = 0 WHERE id = ?', id);
}

/** True when `category` can be chosen for a new expense (built-in or one of your own types) */
export function isExpenseChoice(db: Db, category: string): boolean {
  return expenseChoices(db).some((c) => c.id === category);
}

export interface Expense {
  id: number;
  date: string;
  amount: Qepik;
  category: string;
  note: string;
  paid_from: PaidFrom;
  shift_id: number | null;
  supplier_id: number | null;
  supplier_name: string | null;
  person_id: number | null;
  payroll_id: number | null;
  /** Who got the salary (payroll person, or an old row's user) */
  person_name: string | null;
  created_by_name: string | null;
  created_at: string;
}

export interface ExpenseInput {
  date: string;
  amount: Qepik | null;
  category: string;
  note: string;
  paidFrom: string;
  supplierId?: number | null;
  personId?: number | null;
  payrollId?: number | null;
  /** Drawer only: the closed shift the cash was taken in (left out = the open shift) */
  shiftId?: number;
}

const SELECT = `
  SELECT e.*, s.name AS supplier_name, coalesce(pr.name, p.name) AS person_name, c.name AS created_by_name
  FROM expenses e
  LEFT JOIN suppliers s ON s.id = e.supplier_id
  LEFT JOIN payroll pr ON pr.id = e.payroll_id
  LEFT JOIN users p ON p.id = e.person_id
  LEFT JOIN users c ON c.id = e.created_by`;

/** Writes down an ERP expense (paid in cash or by bank) after checking it. Returns its id. */
export function addExpense(db: Db, input: ExpenseInput, userId: number | null): number {
  if (input.paidFrom !== 'cash' && input.paidFrom !== 'bank') throw new UserError('Choose how it was paid: cash or bank.');
  return insertExpense(db, input, userId);
}

function insertExpense(db: Db, input: ExpenseInput, userId: number | null): number {
  const amount = input.amount;
  if (amount === null || !Number.isInteger(amount) || amount <= 0) throw new UserError('Enter the amount, for example 8.50.');
  if (!CATEGORIES.some((c) => c.id === input.category) && !isExpenseChoice(db, input.category)) throw new UserError('Choose what the money was for.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new UserError('Choose a date.');
  if (input.payrollId) {
    // a salary or bill may be paid ahead, up to the end of next month
    const today = businessDate();
    const endOfNext = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) + 1, 0)).toISOString().slice(0, 10);
    if (input.date > endOfNext) throw new UserError('A payment can be dated at most until the end of next month.');
  } else if (input.date > businessDate()) throw new UserError('The date can’t be in the future.');
  const note = input.note.trim();
  if (input.category === 'other' && !note) throw new UserError('Write a short note: what was it for?');

  return tx(db, () => {
    let shiftId: number | null = null;
    if (input.paidFrom === 'drawer') {
      const shift = input.shiftId ? getShift(db, input.shiftId) : currentShift(db);
      if (!shift) throw new UserError('No shift is open, so nothing can be taken from the drawer.');
      shiftId = shift.id;
    }
    return run(db, `
      INSERT INTO expenses (date, amount, category, note, paid_from, shift_id, supplier_id, person_id, payroll_id, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      input.date, amount, input.category, note, input.paidFrom, shiftId, input.supplierId ?? null, input.personId ?? null, input.payrollId ?? null, userId).id;
  });
}

export interface Payee { id: string; label: string }

/**
 * Who can get a salary from the drawer: people on the monthly salary list (id "payroll:3")
 * and POS users who are not on it (id "user:2"). Admins (owner, technician …) are hidden unless
 * "Gets a salary" is on for them in ERP → Users. Names only — the cashier doesn't see amounts.
 */
export function salaryPeople(db: Db): Payee[] {
  const listed = all<Payee>(db, `
    SELECT 'payroll:' || p.id AS id, p.name AS label FROM payroll p
    WHERE p.kind = 'salary' AND p.active = 1 AND ${AMOUNT_IN_MONTH} > 0`, businessDate().slice(0, 7));
  const names = new Set(listed.map((p) => p.label.trim().toLowerCase()));
  const users = all<Payee>(db, `SELECT 'user:' || id AS id, name AS label FROM users WHERE active = 1 AND ${GETS_SALARY}`)
    .filter((u) => !names.has(u.label.trim().toLowerCase()));
  return [...listed, ...users].sort((a, b) => a.label.localeCompare(b.label));
}

/** Suppliers that can be paid from the drawer (id "supplier:5") */
export function payableSuppliers(db: Db): Payee[] {
  return all<Payee>(db, "SELECT 'supplier:' || id AS id, name AS label FROM suppliers WHERE active = 1 ORDER BY name");
}

/** A cash out nobody wrote down, added to its closed shift (ERP). Dated on the shift's working day. */
export function addForgottenCashOut(db: Db, shiftId: number, userId: number | null, amount: Qepik | null, category: string, note: string, payee = ''): number {
  return tx(db, () => {
    const shift = getShift(db, shiftId);
    if (!shift.closed_at) throw new UserError('This shift is still open. Use “Cash out” on the POS.');
    const id = cashOut(db, userId, amount, category, note, payee, { date: shift.work_day, shiftId });
    refreshClosedShift(db, shiftId);
    return id;
  });
}

/**
 * POS "Cash out": cash taken from the drawer in the open shift.
 * `payee` = who got it (salaries and suppliers only); `when` = a closed shift (addForgottenCashOut).
 */
export function cashOut(db: Db, userId: number | null, amount: Qepik | null, category: string, note: string, payee = '',
  when: { date: string; shiftId?: number } = { date: businessDate() }): number {
  const paid = { ...when, amount, category, note, paidFrom: 'drawer' };
  if (category === 'salaries') {
    if (!salaryPeople(db).some((p) => p.id === payee)) throw new UserError('Choose who got the salary.');
    const id = Number(payee.split(':')[1]);
    return insertExpense(db, { ...paid, ...(payee.startsWith('payroll:') ? { payrollId: id } : { personId: id }) }, userId);
  }
  if (category === 'suppliers') {
    if (!payableSuppliers(db).some((p) => p.id === payee)) throw new UserError('Choose which supplier was paid.');
    return insertExpense(db, { ...paid, supplierId: Number(payee.split(':')[1]) }, userId);
  }
  if (!isExpenseChoice(db, category)) throw new UserError('Choose what the money was for.');
  if (!note.trim()) throw new UserError('Write what you bought, for example “Milk 5 L”.');
  return insertExpense(db, paid, userId);
}

/** "Aysel · advance", "Milla · 2 boxes", "Napkins" — who and what, in one line */
export const expenseText = (e: Expense): string =>
  [e.supplier_name ?? e.person_name, e.note].filter(Boolean).join(' · ') || categoryLabel(e.category);

export function getExpense(db: Db, id: number): Expense {
  const e = one<Expense>(db, `${SELECT} WHERE e.id = ?`, id);
  if (!e) throw new UserError('Expense not found.');
  return e;
}

/** Was this cash out added after its shift was closed? */
export const addedLater = (e: Expense, closedAt: string | null): boolean => closedAt !== null && e.created_at > closedAt;

/**
 * Deletes a mistaken expense. Drawer cash of a closed shift stays:
 * it is already part of that shift's Z report — unless it was added after closing (forgotten cash out).
 * onlyShiftId: from the POS, only cash outs of the open shift can be removed.
 */
export function removeExpense(db: Db, id: number, onlyShiftId?: number): void {
  tx(db, () => {
    const e = getExpense(db, id);
    if (onlyShiftId !== undefined && e.shift_id !== onlyShiftId) throw new UserError('Only cash outs of this shift can be removed here.');
    const closedAt = e.shift_id === null ? null : getShift(db, e.shift_id).closed_at;
    if (closedAt && !addedLater(e, closedAt)) throw new UserError('This cash was taken in a closed shift and is part of its Z report. It can’t be removed.');
    run(db, 'DELETE FROM expenses WHERE id = ?', id);
    if (closedAt) refreshClosedShift(db, e.shift_id);
  });
}

/** Fixes a mistake: an expense booked as cash was paid by bank, or the other way. POS cash outs stay. */
export function switchPaidFrom(db: Db, id: number): 'cash' | 'bank' {
  return tx(db, () => {
    const e = getExpense(db, id);
    if (e.paid_from !== 'cash' && e.paid_from !== 'bank') throw new UserError('Cash taken from the POS drawer is part of its shift and stays cash.');
    const to = e.paid_from === 'cash' ? 'bank' : 'cash';
    run(db, 'UPDATE expenses SET paid_from = ? WHERE id = ?', to, id);
    return to;
  });
}

/** Cash taken from the drawer in a shift */
export function shiftCashOuts(db: Db, shiftId: number): Expense[] {
  return all<Expense>(db, `${SELECT} WHERE e.shift_id = ? ORDER BY e.id`, shiftId);
}

export function expensesInMonth(db: Db, month: string): Expense[] {
  return all<Expense>(db, `${SELECT} WHERE substr(e.date, 1, 7) = ? ORDER BY e.date DESC, e.id DESC`, month);
}

export interface MonthMoney {
  month: string;
  /** Paid sales of the month (staff use is never money in) */
  moneyIn: Qepik;
  cashIn: Qepik;
  cardIn: Qepik;
  orders: number;
  /** All expenses dated in the month */
  moneyOut: Qepik;
  /** Missing (−) or extra (+) money found when shifts were counted */
  drawer: Qepik;
  /** moneyIn − moneyOut + drawer */
  left: Qepik;
  /** Spent per type; each monthly bill (Rent, Utilities …) on its own */
  byCategory: { category: string; label: string; total: Qepik; count: number }[];
  /** Monthly payments (salaries and bills) not paid yet in this month — not money out until paid */
  stillToPay: Qepik;
  /** Goods taken from suppliers and not paid yet (all time, not only this month) */
  owedToSuppliers: Qepik;
  /** Goods suppliers brought in this month (paid or not) */
  delivered: Qepik;
  /** Paid to suppliers in this month (old debts too) */
  paidSuppliers: Qepik;
}

/** Money in vs money out for a month, 1st to the last day. */
export function monthMoney(db: Db, month: string): MonthMoney {
  const sales = one<{ total: number; cash: number; card: number; orders: number }>(db, `
    SELECT coalesce(sum(total), 0) AS total, count(*) AS orders,
      coalesce(sum(cash_amount), 0) AS cash,
      coalesce(sum(card_amount), 0) AS card
    FROM orders WHERE status = 'paid' AND substr(business_date, 1, 7) = ?`, month)!;
  const rows = all<{ category: string; total: number; count: number }>(db, `
    SELECT ${SPENT_KEY} AS category, sum(e.amount) AS total, count(*) AS count
    FROM expenses e LEFT JOIN payroll pr ON pr.id = e.payroll_id
    WHERE substr(e.date, 1, 7) = ? GROUP BY 1 ORDER BY total DESC`, month);
  const moneyOut = rows.reduce((sum, r) => sum + r.total, 0);
  const drawer = drawerDifference(db, `${month}-01`, `${month}-31`).total;
  return {
    month,
    drawer,
    moneyIn: sales.total,
    cashIn: sales.cash,
    cardIn: sales.card,
    orders: sales.orders,
    moneyOut,
    left: sales.total - moneyOut + drawer,
    byCategory: rows.map((r) => ({ ...r, label: categoryLabel(r.category) })),
    stillToPay: stillToPay(db, month),
    owedToSuppliers: totalOwed(db),
    delivered: one<{ n: number }>(db, 'SELECT coalesce(sum(amount), 0) AS n FROM supplier_bills WHERE substr(date, 1, 7) = ?', month)!.n,
    paidSuppliers: rows.find((r) => r.category === 'suppliers')?.total ?? 0,
  };
}

/** For grouping spending: a bill payment is shown under the bill's name (Rent, Utilities …) */
export const SPENT_KEY = "CASE WHEN e.category = 'bills' THEN coalesce(pr.name, 'bills') ELSE e.category END";

/** SQL: a monthly payment's amount in the month given as the first parameter (0 = not on the list yet) */
export const AMOUNT_IN_MONTH = `coalesce((SELECT a.monthly FROM payroll_amounts a
  WHERE a.payroll_id = p.id AND a.from_month <= ? ORDER BY a.from_month DESC LIMIT 1), 0)`;
/** SQL: what was paid of it in the month given as the parameter */
export const PAID_IN_MONTH = `coalesce((SELECT sum(amount) FROM expenses e WHERE e.payroll_id = p.id AND substr(e.date, 1, 7) = ?), 0)`;

/** What is left to pay of the monthly payments in `month` (a bill with any payment that month is settled) */
export function stillToPay(db: Db, month: string): Qepik {
  return one<{ left: number }>(db, `
    SELECT coalesce(sum(CASE WHEN p.kind = 'bill' AND paid > 0 THEN 0 ELSE max(amount - paid, 0) END), 0) AS left
    FROM (SELECT p.kind, ${AMOUNT_IN_MONTH} AS amount, ${PAID_IN_MONTH} AS paid FROM payroll p WHERE p.active = 1) p`, month, month)!.left;
}

/** What we still owe all suppliers together (only positive balances count). */
export function totalOwed(db: Db): Qepik {
  return one<{ owed: number }>(db, `
    SELECT coalesce(sum(CASE WHEN owed > 0 THEN owed END), 0) AS owed FROM (
      SELECT s.id,
        (SELECT coalesce(sum(amount), 0) FROM supplier_bills WHERE supplier_id = s.id)
        - (SELECT coalesce(sum(amount), 0) FROM expenses WHERE supplier_id = s.id) AS owed
      FROM suppliers s)`)!.owed;
}
