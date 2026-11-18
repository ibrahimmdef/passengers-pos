// ─────────────────────────────────────────────────────────────
// TESTS: POS cash out, expenses, suppliers, money in / out of the month     npm test
// ─────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from './helpers.ts';
import { run } from '../src/database/db.ts';
import * as orders from '../src/logic/orders.ts';
import * as expenses from '../src/logic/expenses.ts';
import * as suppliers from '../src/logic/suppliers.ts';
import { currentShift, shiftSummary, closeShift, openShift } from '../src/logic/shifts.ts';
import { dailyResults, currentMonth } from '../src/logic/reports.ts';
import { businessDate } from '../src/logic/money.ts';
import { shiftReportTicket } from '../src/logic/tickets.ts';

function setup() {
  const db = testDb();
  const shift = currentShift(db)!;
  const cat = run(db, "INSERT INTO categories (name) VALUES ('Coffee')").id;
  const latte = run(db, "INSERT INTO products (category_id, name, price) VALUES (?, 'Latte', 580)", cat).id;
  const table = run(db, "INSERT INTO tables (name, kind) VALUES ('Table 1', 'dine_in')").id;
  return { db, shift, user: shift.opened_by, latte, table };
}

test('cash out lowers the expected cash of the shift and shows on the Z report', () => {
  const { db, shift, user, latte, table } = setup();
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'cash', received: 1000 });        // +5.80 cash
  expenses.cashOut(db, user, 800, 'supplies', 'Milk 5 L');           // −8.00
  const z = shiftSummary(db, shift.id);
  assert.equal(z.cashOut, 800);
  assert.equal(z.expectedCash, 580 - 800);
  const closed = closeShift(db, user, 0, '');
  assert.equal(closed.expected_cash, -220);
  const ticket = shiftReportTicket('Z', shiftSummary(db, shift.id), 48).lines.map((l) => ('text' in l ? l.text : '')).join('\n');
  assert.match(ticket, /Cash out \(1\)\s+-8\.00/);
});

test('cash out needs an amount and a note; a mistake can be removed while the shift is open', () => {
  const { db, shift, user } = setup();
  assert.throws(() => expenses.cashOut(db, user, null, 'supplies', 'Milk'), /amount/);
  assert.throws(() => expenses.cashOut(db, user, 500, 'supplies', '  '), /what you bought/);
  assert.throws(() => expenses.cashOut(db, user, 500, 'rent', 'x'), /what the money was for/);
  const id = expenses.cashOut(db, user, 500, 'repairs', 'Tap fixed');
  expenses.removeExpense(db, id, shift.id);
  assert.equal(shiftSummary(db, shift.id).cashOut, 0);

  const kept = expenses.cashOut(db, user, 300, 'other', 'Ice');
  closeShift(db, user, 0, '');
  openShift(db, user, 0);
  assert.throws(() => expenses.removeExpense(db, kept), /closed shift/);
});

test('ERP expenses: from the drawer only with an open shift; month totals by category', () => {
  const { db, user, latte, table } = setup();
  const today = businessDate();
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'card', received: null });
  expenses.addExpense(db, { date: today, amount: 150000, category: 'rent', note: 'November', paidFrom: 'other' }, user);
  expenses.addExpense(db, { date: today, amount: 70000, category: 'salaries', note: '', paidFrom: 'other', personId: user }, user);
  expenses.cashOut(db, user, 800, 'supplies', 'Milk');
  assert.throws(() => expenses.addExpense(db, { date: '2999-01-01', amount: 100, category: 'rent', note: '', paidFrom: 'other' }, user), /future/);
  assert.throws(() => expenses.addExpense(db, { date: today, amount: 100, category: 'other', note: '', paidFrom: 'other' }, user), /short note/);

  const m = expenses.monthMoney(db, currentMonth());
  assert.equal(m.moneyIn, 580);
  assert.equal(m.cardIn, 580);
  assert.equal(m.moneyOut, 150000 + 70000 + 800);
  assert.equal(m.left, 580 - 220800);
  assert.deepEqual(m.byCategory.map((c) => c.category), ['rent', 'salaries', 'supplies']);
  assert.equal(expenses.expensesInMonth(db, currentMonth()).find((e) => e.category === 'salaries')!.person_name, 'Tester');

  closeShift(db, user, 0, '');
  assert.throws(() => expenses.addExpense(db, { date: today, amount: 100, category: 'rent', note: '', paidFrom: 'drawer' }, user), /No shift is open/);
});

test('expenses never change the daily profit / loss', () => {
  const { db, user, latte, table } = setup();
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'cash', received: null });
  const before = dailyResults(db, businessDate(), 1)[0]!.result;
  expenses.addExpense(db, { date: businessDate(), amount: 150000, category: 'rent', note: '', paidFrom: 'other' }, user);
  expenses.cashOut(db, user, 800, 'supplies', 'Milk');
  assert.equal(dailyResults(db, businessDate(), 1)[0]!.result, before);
});

test('suppliers: goods taken raise what we owe, payments lower it and are expenses', () => {
  const { db, user } = setup();
  const today = businessDate();
  const farm = suppliers.saveSupplier(db, null, { name: 'Milk farm', phone: '050 000 00 00', note: '', active: true });
  assert.throws(() => suppliers.saveSupplier(db, null, { name: 'milk farm', phone: '', note: '', active: true }), /already exists/);

  suppliers.addGoods(db, farm, 15000, 'Milk 40 L', today, user);
  assert.equal(suppliers.getSupplier(db, farm).owed, 15000);
  assert.equal(expenses.totalOwed(db), 15000);

  suppliers.paySupplier(db, farm, 10000, 'other', '', today, user);
  assert.equal(suppliers.getSupplier(db, farm).owed, 5000);
  const m = expenses.monthMoney(db, currentMonth());
  assert.equal(m.moneyOut, 10000);
  assert.equal(m.byCategory[0]!.category, 'suppliers');
  assert.equal(m.owedToSuppliers, 5000);

  const history = suppliers.supplierHistory(db, farm);
  assert.deepEqual(history.map((h) => h.kind).sort(), ['goods', 'payment']);
  assert.equal(expenses.expensesInMonth(db, currentMonth())[0]!.supplier_name, 'Milk farm');

  // paying from the drawer counts in the shift's cash
  suppliers.paySupplier(db, farm, 5000, 'drawer', '', today, user);
  assert.equal(suppliers.getSupplier(db, farm).owed, 0);
  assert.equal(shiftSummary(db, currentShift(db)!.id).cashOut, 5000);
});
