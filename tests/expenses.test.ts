// ─────────────────────────────────────────────────────────────
// TESTS: POS cash out, expenses, suppliers, money in / out of the month     npm test
// ─────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from './helpers.ts';
import { run, one } from '../src/database/db.ts';
import * as ing from '../src/logic/ingredients.ts';
import * as orders from '../src/logic/orders.ts';
import * as expenses from '../src/logic/expenses.ts';
import * as suppliers from '../src/logic/suppliers.ts';
import * as auth from '../src/logic/auth.ts';
import * as payroll from '../src/logic/payroll.ts';
import { currentShift, getShift, shiftSummary, closeShift, openShift } from '../src/logic/shifts.ts';
import { dailyResults, currentMonth, monthReport, shiftMonth } from '../src/logic/reports.ts';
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

test('cash out: a salary asks who got it, a supplier payment lowers what we owe and is not a cost', () => {
  const { db, shift, user } = setup();
  const aysel = payroll.savePerson(db, null, 'Aysel', 80000);
  payroll.savePerson(db, null, 'Rent', 150000, 'bill');
  const milla = suppliers.saveSupplier(db, null, { name: 'Milla', phone: '', note: '', active: true });
  suppliers.receiveDelivery(db, milla, { lines: [], other: 5000, note: '', date: businessDate(), paidNow: null, paidFrom: '' }, user);
  // people on the salary list + POS users; never bills
  assert.deepEqual(expenses.salaryPeople(db).map((p) => p.label), ['Aysel', 'Tester']);

  assert.throws(() => expenses.cashOut(db, user, 3000, 'salaries', ''), /who got/);
  assert.throws(() => expenses.cashOut(db, user, 3000, 'salaries', '', `supplier:${milla}`), /who got/);
  assert.throws(() => expenses.cashOut(db, user, 3000, 'suppliers', '', 'supplier:999'), /which supplier/);

  expenses.cashOut(db, user, 3000, 'salaries', '', `payroll:${aysel}`);
  expenses.cashOut(db, user, 2000, 'salaries', 'day', `user:${user}`);
  const paid = expenses.cashOut(db, user, 4000, 'suppliers', '', `supplier:${milla}`);
  assert.deepEqual(expenses.shiftCashOuts(db, shift.id).map(expenses.expenseText), ['Aysel', 'Tester · day', 'Milla']);

  assert.equal(shiftSummary(db, shift.id).expectedCash, shift.opening_cash - 9000);
  assert.equal(suppliers.getSupplier(db, milla).owed, 1000);
  assert.equal(payroll.payrollForMonth(db, currentMonth()).find((p) => p.name === 'Aysel')!.left, 77000);
  // only the salaries are a cost of the month; the goods become a cost when they are sold
  assert.equal(monthReport(db, currentMonth()).spentTotal, 5000);

  expenses.removeExpense(db, paid, shift.id);
  assert.equal(suppliers.getSupplier(db, milla).owed, 5000);
});

test('cash out salary: admins are not offered unless "Gets a salary" is on; anyone can be turned off', () => {
  const { db, user } = setup();
  const names = () => expenses.salaryPeople(db).map((p) => p.label);
  const boss = auth.saveUser(db, null, { name: 'Boss', role: 'admin', pin: '1234', active: true });
  assert.deepEqual(names(), ['Tester']);
  assert.throws(() => expenses.cashOut(db, user, 1000, 'salaries', '', `user:${boss}`), /who got/);
  auth.saveUser(db, boss, { name: 'Boss', role: 'admin', pin: '', active: true, getsSalary: true });
  auth.saveUser(db, user, { name: 'Tester', role: 'cashier', pin: '', active: true, getsSalary: false });
  assert.deepEqual(names(), ['Boss']);
});

test('forgotten cash out: added to its closed shift, the missing money goes away; can be undone', () => {
  const { db, shift, user, latte, table } = setup();
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'cash', received: null });
  assert.throws(() => expenses.addForgottenCashOut(db, shift.id, user, 300, 'other', 'Ice'), /still open/);
  closeShift(db, user, shift.opening_cash + 280, '');        // 3.00 missing
  openShift(db, user, 0);
  const before = monthReport(db, currentMonth());
  assert.equal(before.drawer.total, -300);

  const id = expenses.addForgottenCashOut(db, shift.id, user, 300, 'salaries', '', `user:${user}`);
  run(db, "UPDATE expenses SET created_at = datetime(created_at, '+1 minute') WHERE id = ?", id);
  const after = monthReport(db, currentMonth());
  assert.equal(after.drawer.total, 0);
  assert.equal(after.spentTotal, 300);
  assert.equal(after.netProfit, before.netProfit);           // the same money, now with a name
  assert.equal(shiftSummary(db, currentShift(db)!.id).cashOut, 0); // the open shift is untouched

  expenses.removeExpense(db, id, shift.id);
  assert.equal(monthReport(db, currentMonth()).drawer.total, -300);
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
  assert.throws(() => expenses.removeExpense(db, kept, currentShift(db)!.id), /this shift/);   // not from the POS
  const was = getShift(db, shift.id).expected_cash!;
  assert.equal(expenses.removeExpense(db, kept).amount, 300);                                   // an admin in the ERP can
  assert.equal(getShift(db, shift.id).expected_cash, was + 300);
});

test('ERP expenses: from the drawer only with an open shift; month totals by category', () => {
  const { db, user, latte, table } = setup();
  const today = businessDate();
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'card', received: null });
  expenses.addExpense(db, { date: today, amount: 150000, category: 'rent', note: 'November', paidFrom: 'bank' }, user);
  expenses.addExpense(db, { date: today, amount: 70000, category: 'salaries', note: '', paidFrom: 'cash', personId: user }, user);
  expenses.cashOut(db, user, 800, 'supplies', 'Milk');
  assert.throws(() => expenses.addExpense(db, { date: '2999-01-01', amount: 100, category: 'rent', note: '', paidFrom: 'bank' }, user), /future/);
  assert.throws(() => expenses.addExpense(db, { date: today, amount: 100, category: 'other', note: '', paidFrom: 'bank' }, user), /short note/);
  assert.throws(() => expenses.addExpense(db, { date: today, amount: 100, category: 'rent', note: '', paidFrom: 'drawer' }, user), /cash or bank/);

  const m = expenses.monthMoney(db, currentMonth());
  assert.equal(m.moneyIn, 580);
  assert.equal(m.cardIn, 580);
  assert.equal(m.moneyOut, 150000 + 70000 + 800);
  assert.equal(m.left, 580 - 220800);
  assert.deepEqual(m.byCategory.map((c) => c.category), ['rent', 'salaries', 'supplies']);
  assert.equal(expenses.expensesInMonth(db, currentMonth()).find((e) => e.category === 'salaries')!.person_name, 'Tester');

  closeShift(db, user, 0, '');
  assert.throws(() => expenses.cashOut(db, user, 100, 'supplies', 'Milk'), /No shift is open/);
});

test('expenses never change the daily profit / loss', () => {
  const { db, user, latte, table } = setup();
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'cash', received: null });
  const before = dailyResults(db, businessDate(), 1)[0]!.result;
  expenses.addExpense(db, { date: businessDate(), amount: 150000, category: 'rent', note: '', paidFrom: 'bank' }, user);
  expenses.cashOut(db, user, 800, 'supplies', 'Milk');
  assert.equal(dailyResults(db, businessDate(), 1)[0]!.result, before);
  // The month's net profit takes running costs (rent, cash out shopping) but not supplier payments
  const r = monthReport(db, currentMonth());
  assert.equal(r.spentTotal, 150800);
  assert.equal(r.netProfit, r.goodsProfit - 150800);
});

test('suppliers: New item makes an ingredient on their list; a taken name changes nothing', () => {
  const { db } = setup();
  const farm = suppliers.saveSupplier(db, null, { name: 'Milk farm', phone: '', note: '', active: true });
  const id = suppliers.addNewItem(db, farm, { name: ' Oat milk ', unit: 'ml', lowLevel: 1000 });
  assert.deepEqual(suppliers.supplierItems(db, farm).map((i) => [i.id, i.name, i.unit, i.stock_qty]), [[id, 'Oat milk', 'ml', 0]]);
  assert.equal(ing.getIngredient(db, id).low_level, 1000);

  assert.throws(() => suppliers.addNewItem(db, farm, { name: 'Oat milk', unit: 'ml', lowLevel: 0 }), /Edit items/);
  run(db, 'UPDATE ingredients SET active = 0 WHERE id = ?', id);
  assert.throws(() => suppliers.addNewItem(db, farm, { name: 'Oat milk', unit: 'ml', lowLevel: 0 }), /hidden/);
  assert.throws(() => suppliers.addNewItem(db, farm, { name: 'Cups', unit: 'box', lowLevel: 0 }), /unit/);
  assert.equal(suppliers.supplierItems(db, farm).length, 1);
});

test('suppliers: a delivery offers their items, raises stock and cost, and what we owe; payments lower it', () => {
  const { db, user } = setup();
  const today = businessDate();
  const milk = run(db, "INSERT INTO ingredients (name, unit) VALUES ('Milk', 'ml')").id;
  const syrup = run(db, "INSERT INTO ingredients (name, unit) VALUES ('Syrup', 'ml')").id;
  const farm = suppliers.saveSupplier(db, null, { name: 'Milk farm', phone: '', note: '', active: true });
  const fineCup = suppliers.saveSupplier(db, null, { name: 'Fine Cup', phone: '', note: '', active: true });
  assert.throws(() => suppliers.saveSupplier(db, null, { name: 'milk farm', phone: '', note: '', active: true }), /already exists/);

  // each supplier offers only what they bring
  suppliers.setIngredientSuppliers(db, milk, [farm]);
  suppliers.addSupplierItem(db, fineCup, 'ingredient', syrup);
  assert.deepEqual(suppliers.supplierItems(db, farm).map((i) => i.name), ['Milk']);
  assert.deepEqual(suppliers.supplierItems(db, fineCup).map((i) => i.name), ['Syrup']);

  // 40 L milk for 150 ₼, not paid yet
  const bill = suppliers.receiveDelivery(db, farm, {
    lines: [{ kind: 'ingredient', id: milk, qty: 40000, price: 15000 }], other: null, note: '', date: today, paidNow: null, paidFrom: 'cash',
  }, user);
  const m = one<{ stock_qty: number; cost_per_1000: number }>(db, 'SELECT stock_qty, cost_per_1000 FROM ingredients WHERE id = ?', milk)!;
  assert.equal(m.stock_qty, 40000);
  assert.equal(m.cost_per_1000, 375);                 // 3.75 ₼ per L
  assert.equal(suppliers.getSupplier(db, farm).owed, 15000);
  assert.match(suppliers.supplierHistory(db, farm)[0]!.note, /Milk 40 L/);

  suppliers.paySupplier(db, farm, 10000, 'bank', '', today, user);
  assert.equal(suppliers.getSupplier(db, farm).owed, 5000);
  const money = expenses.monthMoney(db, currentMonth());
  assert.equal(money.moneyOut, 10000);
  assert.equal(money.owedToSuppliers, 5000);
  assert.equal(expenses.expensesInMonth(db, currentMonth())[0]!.paid_from, 'bank');
  // supplier payments never touch the POS drawer
  assert.equal(shiftSummary(db, currentShift(db)!.id).cashOut, 0);

  // paid at once on delivery
  suppliers.receiveDelivery(db, fineCup, {
    lines: [{ kind: 'ingredient', id: syrup, qty: 5000, price: 6000 }], other: null, note: '', date: today, paidNow: 6000, paidFrom: 'cash',
  }, user);
  assert.equal(suppliers.getSupplier(db, fineCup).owed, 0);

  // a wrong delivery is deleted: stock goes back, debt goes away
  suppliers.removeDelivery(db, bill);
  assert.equal(one<{ q: number }>(db, 'SELECT stock_qty AS q FROM ingredients WHERE id = ?', milk)!.q, 0);
  assert.equal(suppliers.getSupplier(db, farm).owed, -10000);

  assert.throws(() => suppliers.receiveDelivery(db, farm, { lines: [], other: null, note: '', date: today, paidNow: null, paidFrom: 'cash' }, user), /at least one/);
  assert.throws(() => suppliers.paySupplier(db, farm, 100, 'drawer', '', today, user), /cash or bank/);
});

test('counting less than in stock shows the lost value; the monthly report adds up the month', () => {
  const { db, user, latte, table } = setup();
  const beans = run(db, "INSERT INTO ingredients (name, unit, stock_qty, cost_per_1000) VALUES ('Beans', 'g', 1000, 3000)").id;
  ing.moveIngredient(db, beans, 'count', 800, '');      // 200 g missing at 30 ₼/kg = 6 ₼
  const move = one<{ cost: number; qty_delta: number }>(db, "SELECT cost, qty_delta FROM ingredient_moves WHERE reason = 'adjust'")!;
  assert.deepEqual({ ...move }, { cost: 600, qty_delta: -200 });

  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'cash', received: null });
  const r = monthReport(db, currentMonth());
  assert.equal(r.totals.revenue, 580);
  assert.equal(r.orders, 1);
  assert.equal(r.countLost, 600);
  assert.equal(r.losses.count, 600);
  assert.equal(r.goodsProfit, r.totals.grossProfit - 600);
  assert.equal(r.days.length, Number(businessDate().slice(8, 10)));
  assert.equal(r.days[0]!.date, businessDate());
  void user;
});

// ── Salaries, simple categories, repeat orders ──

test('salaries: set a monthly salary, pay in parts, it counts as an expense of that day', () => {
  const { db, user } = setup();
  const today = businessDate();
  const aysel = payroll.savePerson(db, null, 'Aysel', 80000);
  assert.throws(() => payroll.savePerson(db, null, 'aysel', 100), /already on the list/);
  payroll.paySalary(db, aysel, 30000, 'cash', today, '', user);
  let [p] = payroll.payrollForMonth(db, currentMonth());
  assert.deepEqual({ paid: p!.paid, left: p!.left }, { paid: 30000, left: 50000 });
  payroll.paySalary(db, aysel, 50000, 'bank', today, '', user);
  [p] = payroll.payrollForMonth(db, currentMonth());
  assert.equal(p!.left, 0);

  const list = expenses.expensesInMonth(db, currentMonth());
  assert.equal(list[0]!.person_name, 'Aysel');
  assert.equal(list[0]!.category, 'salaries');
  // the monthly report takes paid salaries (and other spending) from the profit
  expenses.addExpense(db, { date: today, amount: 1500, category: 'extra', note: 'Ice', paidFrom: 'cash' }, user);
  assert.equal(monthReport(db, currentMonth()).spentTotal, 80000 + 1500);

  payroll.removePerson(db, aysel); // off the list, but this month's payments still show
  assert.equal(payroll.payrollForMonth(db, currentMonth()).length, 1);
});

test('monthly bills: only a plan until paid, then an expense under the bill name', () => {
  const { db, user } = setup();
  const today = businessDate();
  const rent = payroll.savePerson(db, null, 'Rent', 150000, 'bill');
  payroll.savePerson(db, null, 'Aysel', 80000);
  let m = expenses.monthMoney(db, currentMonth());
  assert.equal(m.stillToPay, 230000);
  assert.equal(m.moneyOut, 0); // nothing paid yet = no money out

  payroll.paySalary(db, rent, 150000, 'bank', today, '', user);
  m = expenses.monthMoney(db, currentMonth());
  assert.equal(m.stillToPay, 80000);
  assert.equal(m.moneyOut, 150000);
  assert.deepEqual(m.byCategory.map((c) => c.label), ['Rent']);
  assert.equal(expenses.expensesInMonth(db, currentMonth())[0]!.category, 'bills');
  assert.deepEqual(monthReport(db, currentMonth()).spent.map((c) => c.category), ['Rent']);
  // a bill paid with a different amount (utilities change every month) is settled
  const util = payroll.savePerson(db, null, 'Utilities', 30000, 'bill');
  payroll.paySalary(db, util, 25794, 'bank', today, '', user);
  assert.equal(expenses.monthMoney(db, currentMonth()).stillToPay, 80000);
});

test('a raise counts from this month; a late payment can be dated into last month', () => {
  const { db, user } = setup();
  const month = currentMonth();
  const last = shiftMonth(month, -1);
  const aysel = payroll.savePerson(db, null, 'Aysel', 70000);
  run(db, "UPDATE payroll_amounts SET from_month = '2000-01' WHERE payroll_id = ?", aysel); // on the list for a long time
  payroll.savePerson(db, aysel, 'Aysel', 75000); // raise
  assert.equal(payroll.payrollForMonth(db, month)[0]!.monthly, 75000);
  assert.equal(payroll.payrollForMonth(db, last)[0]!.monthly, 70000, 'last month keeps the old salary');

  // last month's salary paid late, dated on its last day → it counts in last month
  const lastDay = new Date(Date.UTC(Number(last.slice(0, 4)), Number(last.slice(5, 7)), 0)).toISOString().slice(0, 10);
  payroll.paySalary(db, aysel, 70000, 'cash', lastDay, '', user);
  assert.equal(payroll.payrollForMonth(db, last)[0]!.left, 0);
  assert.equal(expenses.monthMoney(db, last).moneyOut, 70000);
  assert.equal(expenses.monthMoney(db, month).stillToPay, 75000);

  // a payment added this month is not on the list in earlier months
  payroll.savePerson(db, null, 'Internet', 4000, 'bill');
  assert.equal(payroll.payrollForMonth(db, last).length, 1);
});

test('own expense types can be added, used on the POS and in the ERP, and hidden', () => {
  const { db, user } = setup();
  expenses.addExpenseType(db, 'Cleaning');
  assert.throws(() => expenses.addExpenseType(db, 'cleaning'), /already exists/);
  assert.throws(() => expenses.addExpenseType(db, 'Market'), /already exists/);
  assert.ok(expenses.expenseChoices(db).some((c) => c.id === 'Cleaning'));
  expenses.addExpense(db, { date: businessDate(), amount: 900, category: 'Cleaning', note: '', paidFrom: 'cash' }, user);
  expenses.cashOut(db, user, 300, 'Cleaning', 'Soap');
  assert.throws(() => expenses.cashOut(db, user, 300, 'Nope', 'x'), /what the money was for/);

  const [type] = expenses.listExpenseTypes(db);
  expenses.removeExpenseType(db, type!.id);
  assert.ok(!expenses.expenseChoices(db).some((c) => c.id === 'Cleaning'));
  // old expenses keep their type
  assert.equal(expenses.monthMoney(db, currentMonth()).byCategory[0]!.label, 'Cleaning');
});

test('a repeat order starts with the last amount and price, and can be paid in full at once', () => {
  const { db, user } = setup();
  const today = businessDate();
  const milk = run(db, "INSERT INTO ingredients (name, unit) VALUES ('Milk', 'ml')").id;
  const farm = suppliers.saveSupplier(db, null, { name: 'Milk farm', phone: '', note: '', active: true });
  suppliers.addSupplierItem(db, farm, 'ingredient', milk);
  assert.equal(suppliers.supplierItems(db, farm)[0]!.last_qty, null);
  assert.equal(suppliers.lastPaidFrom(db, farm), '');

  suppliers.receiveDelivery(db, farm, {
    lines: [{ kind: 'ingredient', id: milk, qty: 40000, price: 15000 }], other: null, note: '', date: today,
    paidNow: null, paidInFull: true, paidFrom: 'cash',
  }, user);
  const [item] = suppliers.supplierItems(db, farm);
  assert.deepEqual({ qty: item!.last_qty, price: item!.last_price }, { qty: 40000, price: 15000 });
  assert.equal(suppliers.lastPaidFrom(db, farm), 'cash');
  assert.equal(suppliers.getSupplier(db, farm).owed, 0); // paid in full
});

test('what a supplier brings is set in one go (tick boxes)', () => {
  const { db } = setup();
  const milk = run(db, "INSERT INTO ingredients (name, unit) VALUES ('Milk', 'ml')").id;
  const syrup = run(db, "INSERT INTO ingredients (name, unit) VALUES ('Syrup', 'ml')").id;
  const farm = suppliers.saveSupplier(db, null, { name: 'Fine Cup', phone: '', note: '', active: true });
  suppliers.setSupplierItems(db, farm, [`ingredient:${milk}`, `ingredient:${syrup}`]);
  assert.deepEqual(suppliers.supplierItems(db, farm).map((i) => i.name), ['Milk', 'Syrup']);
  suppliers.setSupplierItems(db, farm, [`ingredient:${syrup}`]);
  assert.deepEqual(suppliers.supplierItems(db, farm).map((i) => i.name), ['Syrup']);
  assert.equal(suppliers.allItems(db).length, 2);
});

// ── Discount and Cash + Card ──

test('a discount lowers the total, the sales and the profit; it shows on the receipt and the Z report', () => {
  const { db, shift, user, latte, table } = setup();             // Latte 5.80
  orders.addItem(db, table, latte);
  orders.addItem(db, table, latte);                                // 11.60
  assert.throws(() => orders.setDiscount(db, table, 120, null), /0 and 100/);
  orders.setDiscount(db, table, 10, null);                         // −10% on the order, before Pay
  const r = orders.pay(db, table, { method: 'cash', received: 2000 }, user);
  assert.equal(r.total, 1044);                                     // 11.60 − 1.16
  assert.equal(r.change, 956);
  const order = orders.getOrder(db, r.orderId)!;
  assert.deepEqual([order.subtotal, order.discount, order.discount_percent, order.cash_amount], [1160, 116, 10, 1044]);
  const z = shiftSummary(db, shift.id);
  assert.deepEqual([z.revenue, z.cash, z.discount, z.discountOrders], [1044, 1044, 116, 1]);
});

test('cash + card: the card part goes to card, the rest to the drawer', () => {
  const { db, shift, user, latte, table } = setup();
  orders.addItem(db, table, latte);                                // 5.80
  assert.throws(() => orders.pay(db, table, { method: 'split', received: null, cardPart: 580 }, user), /card part/);
  const r = orders.pay(db, table, { method: 'split', received: null, cardPart: 300 }, user);
  assert.deepEqual([r.card, r.cash], [300, 280]);
  const z = shiftSummary(db, shift.id);
  assert.deepEqual([z.revenue, z.cash, z.card], [580, 280, 300]);
  assert.equal(z.expectedCash, z.shift.opening_cash + 280);       // only the cash part is in the drawer
  const month = expenses.monthMoney(db, currentMonth());
  assert.deepEqual([month.cashIn, month.cardIn], [280, 300]);
});

test('discount before Pay: a % follows the order, an amount stays, never more than the order', () => {
  const { db, latte, table } = setup();                              // Latte 5.80
  orders.addItem(db, table, latte);
  orders.setDiscount(db, table, 20, null);
  assert.equal(orders.openOrder(db, table)!.total, 464);            // 5.80 − 1.16
  orders.addItem(db, table, latte);                                  // 11.60 → −20% = 2.32
  assert.deepEqual([orders.openOrder(db, table)!.discount, orders.openOrder(db, table)!.total], [232, 928]);
  orders.setDiscount(db, table, 0, 200);                             // −2.00 ₼ instead
  orders.addItem(db, table, latte);
  assert.deepEqual([orders.openOrder(db, table)!.discount, orders.openOrder(db, table)!.total], [200, 1540]);
  assert.throws(() => orders.setDiscount(db, table, 0, 99999), /more than the order/);
  orders.setDiscount(db, table, 0, null);                            // no discount
  assert.equal(orders.openOrder(db, table)!.total, 1740);
});

test('a fixed ₼ discount comes back when items are added again', () => {
  const { db, latte, table } = setup();                              // Latte 5.80
  orders.addItem(db, table, latte);
  orders.addItem(db, table, latte);                                  // 11.60
  orders.setDiscount(db, table, 0, 1000);                            // −10.00 ₼
  const item = orders.openOrder(db, table)!.items[0]!.id;
  orders.changeQty(db, item, -1);                                    // 5.80 → discount can only be 5.80
  assert.deepEqual([orders.openOrder(db, table)!.discount, orders.openOrder(db, table)!.total], [580, 0]);
  orders.addItem(db, table, latte);                                  // back to 11.60 → −10.00 again
  assert.deepEqual([orders.openOrder(db, table)!.discount, orders.openOrder(db, table)!.total], [1000, 160]);
});

test('treat (ikram): free for the guest, not a sale, its cost is a loss', () => {
  const { db, shift, user, latte, table } = setup();                // Latte 5.80, cost 1.00 below
  run(db, 'UPDATE products SET track_stock = 1, stock_qty = 10, unit_cost = 100 WHERE id = ?', latte);
  orders.addItem(db, table, latte);
  orders.addItem(db, table, latte);                                  // 2 × 5.80
  const itemId = orders.openOrder(db, table)!.items[0]!.id;
  orders.changeTreat(db, itemId, 1);                                 // one is free
  assert.equal(orders.openOrder(db, table)!.total, 580);
  orders.changeTreat(db, itemId, 1);
  orders.changeTreat(db, itemId, 1);                                 // can't be more than the line
  assert.equal(orders.openOrder(db, table)!.items[0]!.treat_qty, 2);
  orders.changeTreat(db, itemId, -1);
  orders.changeQty(db, itemId, -1, user);                            // 1 left → treat follows (max 1)
  assert.equal(orders.openOrder(db, table)!.items[0]!.treat_qty, 1);
  assert.equal(orders.openOrder(db, table)!.total, 0);
  orders.addItem(db, table, latte);                                  // 2 lattes, 1 free → 5.80

  orders.pay(db, table, { method: 'cash', received: null }, user);
  const day = dailyResults(db, businessDate(), 1)[0]!;
  assert.deepEqual([day.revenue, day.cost, day.treatCost, day.result], [580, 100, 100, 380]);
  const month = monthReport(db, currentMonth());
  assert.equal(month.losses.treats, 100);
  const z = shiftSummary(db, shift.id);
  assert.deepEqual([z.revenue, z.treatItems, z.treatCost], [580, 1, 100]);
  // both lattes left stock
  assert.equal(one<{ stock_qty: number }>(db, 'SELECT stock_qty FROM products WHERE id = ?', latte)!.stock_qty, 8);
});

test('fix payment: cash ↔ card; a closed shift gets its expected cash again', () => {
  const { db, shift, user, latte, table } = setup();
  orders.addItem(db, table, latte);
  const { orderId } = orders.pay(db, table, { method: 'cash', received: null }, user);   // 5.80 cash
  closeShift(db, user, 0, '');
  const before = one<{ e: number }>(db, 'SELECT expected_cash AS e FROM shifts WHERE id = ?', shift.id)!.e;
  orders.fixPayment(db, orderId, 'card', null);                    // it was really card
  const o = orders.getOrder(db, orderId)!;
  assert.deepEqual([o.cash_amount, o.card_amount, o.total], [0, 580, 580]);
  assert.equal(one<{ e: number }>(db, 'SELECT expected_cash AS e FROM shifts WHERE id = ?', shift.id)!.e, before - 580);
  assert.throws(() => orders.fixPayment(db, orderId, 'split', 600), /card part/);
  orders.fixPayment(db, orderId, 'split', 200);
  assert.deepEqual([orders.getOrder(db, orderId)!.cash_amount, orders.getOrder(db, orderId)!.card_amount], [380, 200]);
});

test('refund: money back, sale 0, the goods cost is a loss; only in the open shift', () => {
  const { db, shift, user, latte, table } = setup();
  run(db, 'UPDATE products SET track_stock = 1, stock_qty = 10, unit_cost = 100 WHERE id = ?', latte);
  orders.addItem(db, table, latte);
  const { orderId } = orders.pay(db, table, { method: 'cash', received: null }, user);
  assert.throws(() => orders.refundOrder(db, orderId, '', user), /why/);
  orders.refundOrder(db, orderId, 'Cold coffee', user);
  const o = orders.getOrder(db, orderId)!;
  assert.deepEqual([o.status, o.total, o.cash_amount, o.refunded_amount, o.refunded_cash, o.items[0]!.treat_qty], ['paid', 0, 0, 580, 580, 1]);
  const z = shiftSummary(db, shift.id);
  assert.deepEqual([z.revenue, z.expectedCash - shift.opening_cash, z.refunds, z.refundValue, z.treatCost], [0, 0, 1, 580, 100]);
  assert.equal(one<{ q: number }>(db, 'SELECT stock_qty AS q FROM products WHERE id = ?', latte)!.q, 9);   // it was made
  assert.throws(() => orders.refundOrder(db, orderId, 'again', user), /already/);
  // an order of a closed shift can't be refunded here
  orders.addItem(db, table, latte);
  const second = orders.pay(db, table, { method: 'card', received: null }, user).orderId;
  closeShift(db, user, 0, '');
  openShift(db, user, 0);
  assert.throws(() => orders.refundOrder(db, second, 'late', user), /where the money/);
});

test('remove a salary: still owed this month, gone next month; a mistake is deleted; pay ahead', () => {
  const { db, user } = setup();
  const month = currentMonth();
  const next = shiftMonth(month, 1);
  const murad = payroll.savePerson(db, null, 'Murad', 60000);
  run(db, "UPDATE payroll_amounts SET from_month = '2000-01' WHERE payroll_id = ?", murad);   // on the list for a long time
  assert.equal(payroll.removePerson(db, murad), 'ends');
  let [p] = payroll.payrollForMonth(db, month);
  assert.deepEqual([p!.left, p!.ends], [60000, true]);              // this month is still owed
  assert.equal(expenses.stillToPay(db, month), 60000);
  assert.equal(payroll.payrollForMonth(db, next).length, 0);         // next month: not on the list
  payroll.savePerson(db, murad, 'Murad', 60000);                     // changed our mind: keep him
  [p] = payroll.payrollForMonth(db, month);
  assert.equal(p!.ends, false);
  assert.equal(payroll.payrollForMonth(db, next).length, 1);

  const typo = payroll.savePerson(db, null, 'Rnet', 3000, 'bill');   // added by mistake, never paid
  assert.equal(payroll.removePerson(db, typo), 'deleted');
  assert.equal(one<{ n: number }>(db, 'SELECT count(*) AS n FROM payroll WHERE id = ?', typo)!.n, 0);

  // rent paid ahead: dated the 1st of next month, it counts next month
  const rent = payroll.savePerson(db, null, 'Rent', 150000, 'bill');
  payroll.paySalary(db, rent, 150000, 'bank', `${next}-01`, '', user);
  assert.equal(payroll.payrollForMonth(db, next).find((r) => r.id === rent)!.left, 0);
  assert.equal(payroll.payrollForMonth(db, month).find((r) => r.id === rent)!.left, 150000);
  assert.throws(() => payroll.paySalary(db, rent, 100, 'bank', `${shiftMonth(month, 2)}-01`, '', user), /end of next month/);
});

test('suppliers: goods without a price still go into stock; we owe nothing and the cost stays', () => {
  const db = testDb();
  const cat = run(db, "INSERT INTO categories (name) VALUES ('Desserts')").id;
  const tart = run(db, "INSERT INTO products (category_id, name, price, track_stock, stock_qty, unit_cost) VALUES (?, 'Tart', 200, 1, 1, 100)", cat).id;
  const home = suppliers.saveSupplier(db, null, { name: 'Home', phone: '', note: '', active: true });
  const came = (qty: number, price: number | null) => suppliers.receiveDelivery(db, home, {
    lines: [{ kind: 'product', id: tart, qty, price }], other: null, note: '', date: businessDate(), paidNow: null, paidInFull: true, paidFrom: 'cash',
  }, null);
  const now = () => one<{ stock_qty: number; unit_cost: number }>(db, 'SELECT stock_qty, unit_cost FROM products WHERE id = ?', tart)!;
  came(5, null);
  const free = came(4, 0);
  assert.deepEqual({ ...now() }, { stock_qty: 10, unit_cost: 100 });
  assert.equal(suppliers.getSupplier(db, home).owed, 0);
  assert.equal(suppliers.supplierHistory(db, home).length, 2);   // two deliveries, no payment
  suppliers.removeDelivery(db, free);
  assert.equal(now().stock_qty, 6);
});
