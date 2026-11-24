// ─────────────────────────────────────────────────────────────
// TESTS: cash & bank balance, count hints, closed-shift refunds, expense cash ↔ bank,
//        ingredient usage, change log, table types     npm test
// ─────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from './helpers.ts';
import { run, one } from '../src/database/db.ts';
import * as orders from '../src/logic/orders.ts';
import * as expenses from '../src/logic/expenses.ts';
import * as cashbank from '../src/logic/cashbank.ts';
import * as ing from '../src/logic/ingredients.ts';
import * as usage from '../src/logic/usage.ts';
import * as audit from '../src/logic/audit.ts';
import * as tablesAdmin from '../src/logic/tables-admin.ts';
import { removeTable } from '../src/logic/remove.ts';
import { currentShift, closeShift, openShift } from '../src/logic/shifts.ts';
import { currentMonth } from '../src/logic/reports.ts';
import { businessDate } from '../src/logic/money.ts';

function setup() {
  const db = testDb();
  const shift = currentShift(db)!;
  const cat = run(db, "INSERT INTO categories (name) VALUES ('Coffee')").id;
  const latte = run(db, "INSERT INTO products (category_id, name, price) VALUES (?, 'Latte', 580)", cat).id;
  const table = run(db, "INSERT INTO tables (name, kind) VALUES ('Table 1', 'dine_in')").id;
  return { db, shift, user: shift.opened_by, latte, table, today: businessDate() };
}

test('cash and bank: sales, expenses, transfer, owner; a count finds a cash ↔ bank mistake', () => {
  const { db, user, latte, table, today } = setup();
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'cash', received: null }, user);       // cash +5.80
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'card', received: null }, user);       // bank +5.80
  const exp = expenses.addExpense(db, { date: today, amount: 100, category: 'supplies', note: 'Sugar', paidFrom: 'cash' }, user);
  cashbank.transfer(db, 'cash', 200, today, '', user);
  cashbank.ownerMove(db, 'cash', 'out', 50, today, 'lunch', user);
  assert.equal(cashbank.balanceAt(db, 'cash', today), 580 - 100 - 200 - 50);
  assert.equal(cashbank.balanceAt(db, 'bank', today), 580 + 200);

  // the sugar was really paid by bank: cash has 1.00 ₼ more than the books
  const check = cashbank.checkCount(db, 'cash', 330, today);
  assert.equal(check.diff, 100);
  assert.match(check.hints[0]!.text, /booked as cash — was it paid by bank/);
  assert.equal(expenses.switchPaidFrom(db, exp), 'bank');
  assert.equal(cashbank.recordCount(db, 'cash', 330, today, user), 0);   // now it matches
  assert.equal(cashbank.recordCount(db, 'cash', 300, today, user), -30); // 0.30 ₼ missing
  assert.equal(cashbank.balanceAt(db, 'cash', today), 300);

  // removing a transfer removes both sides
  const t = one<{ id: number }>(db, "SELECT id FROM money_moves WHERE kind = 'transfer' LIMIT 1")!.id;
  cashbank.removeMove(db, t);
  assert.equal(one<{ n: number }>(db, "SELECT count(*) AS n FROM money_moves WHERE kind = 'transfer'")!.n, 0);
  assert.throws(() => cashbank.transfer(db, 'cash', 0, today, '', user), /amount/);
});

test('POS cash outs stay cash', () => {
  const { db, user } = setup();
  const id = expenses.cashOut(db, user, 500, 'supplies', 'Milk');
  assert.throws(() => expenses.switchPaidFrom(db, id), /drawer/);
});

test('refund of a closed shift: given back from cash, or the money never came', () => {
  const { db, user, latte, table, today } = setup();
  orders.addItem(db, table, latte);
  const byCard = orders.pay(db, table, { method: 'card', received: null }, user).orderId;
  orders.addItem(db, table, latte);
  const unpaid = orders.pay(db, table, { method: 'cash', received: null }, user).orderId;
  const old = currentShift(db)!;
  closeShift(db, user, 0, 'cash order never paid');                     // drawer short 5.80
  openShift(db, user, 0);
  assert.equal(cashbank.balanceAt(db, 'cash', today), 0);               // +5.80 sale −5.80 short
  assert.throws(() => orders.refundOrder(db, byCard, 'late', user), /where the money/);

  // card sale, the guest came back the next day: the bank keeps it, cash pays it back
  orders.refundOrder(db, byCard, 'Came back', user, 'cash');
  assert.equal(orders.getOrder(db, byCard)!.total, 0);
  assert.equal(cashbank.balanceAt(db, 'bank', today), 580);
  assert.equal(cashbank.balanceAt(db, 'cash', today), -580);

  // the cash order was never paid: taken off the sales, the drawer is no longer short
  orders.refundOrder(db, unpaid, 'Walked out', user, 'none');
  assert.equal(one<{ e: number }>(db, 'SELECT expected_cash AS e FROM shifts WHERE id = ?', old.id)!.e, 0);
  assert.equal(cashbank.balanceAt(db, 'cash', today), -580);
  assert.equal(one<{ n: number }>(db, "SELECT count(*) AS n FROM money_moves WHERE kind = 'refund'")!.n, 2);
});

test('usage: recipe vs real, stock on a day', () => {
  const { db, user, latte, table, today } = setup();
  const milk = ing.saveIngredient(db, null, { name: 'Milk', unit: 'ml', lowLevel: 0, active: true });
  ing.moveIngredient(db, milk, 'receive', 1000, '', 200);              // 2.00 ₼ / L
  ing.setRecipeLine(db, latte, milk, 200);
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'cash', received: null }, user);
  ing.moveIngredient(db, milk, 'waste', 100, 'spilled');
  ing.moveIngredient(db, milk, 'count', 600, '');                        // 100 ml missing
  const row = usage.usageInMonth(db, currentMonth()).find((r) => r.name === 'Milk')!;
  assert.deepEqual([row.received, row.sold, row.byRecipe, row.waste, row.counted, row.atEnd, row.overRecipe],
    [1000, 200, 200, 100, -100, 600, 200]);
  const onDay = usage.stockOnDay(db, today).find((r) => r.name === 'Milk')!;
  assert.deepEqual([onDay.qty, onDay.value], [600, 120]);
});

test('change log: what changed, before → after', () => {
  const { db, latte, user } = setup();
  const snap = audit.snapshot(db, `/admin/products/${latte}`);
  run(db, 'UPDATE products SET price = 600 WHERE id = ?', latte);
  const detail = audit.changesSince(db, snap);
  assert.match(detail, /^Latte · price: 5\.80.* → 6\.00/);
  audit.logChange(db, user, snap.area, 'Product saved', detail);
  assert.equal(audit.listChanges(db)[0]!.action, 'Product saved');
  assert.doesNotMatch(audit.formSummary({ name: 'Ali', pin: '1234' }), /1234/);
});

test('table types: add a takeaway table; one takeaway always stays', () => {
  const { db } = setup();
  const first = run(db, "INSERT INTO tables (name, kind) VALUES ('Takeaway', 'takeaway')").id;
  assert.throws(() => removeTable(db, first), /at least one/i);
  tablesAdmin.addTable(db, 'Wolt', 'takeaway');
  const wolt = one<{ id: number; kind: string }>(db, "SELECT id, kind FROM tables WHERE name = 'Wolt'")!;
  assert.equal(wolt.kind, 'takeaway');
  assert.equal(removeTable(db, first), 'deleted');
  assert.throws(() => tablesAdmin.updateTable(db, wolt.id, 'Wolt', true, 'dine_in'), /at least one/i);
  assert.throws(() => tablesAdmin.addTable(db, 'X', 'staff'), /type/);
});

test('table areas: a new Terrace table goes to the Terrace, POS groups by area', () => {
  const { db } = setup();
  tablesAdmin.addArea(db, 'Terrace');
  const [floor, terrace] = tablesAdmin.listAreas(db);
  assert.deepEqual([floor!.name, terrace!.name], ['Floor', 'Terrace']);
  tablesAdmin.addTable(db, 'Terrace 1', `area-${terrace!.id}`);
  const t = one<{ id: number; kind: string; area_id: number }>(db, "SELECT id, kind, area_id FROM tables WHERE name = 'Terrace 1'")!;
  assert.deepEqual([t.kind, t.area_id], ['dine_in', terrace!.id]);
  const overview = orders.tablesOverview(db).find((x) => x.id === t.id)!;
  assert.equal(overview.area_name, 'Terrace');
  // move it to the Floor, then the empty Terrace can be removed; the last area stays
  assert.throws(() => tablesAdmin.removeArea(db, terrace!.id), /still has tables/);
  tablesAdmin.updateTable(db, t.id, 'Terrace 1', true, `area-${floor!.id}`);
  tablesAdmin.removeArea(db, terrace!.id);
  assert.throws(() => tablesAdmin.addArea(db, 'Floor'), /already exists/);
  assert.throws(() => tablesAdmin.addTable(db, 'X', 'area-999'), /type/);
});

test('period report: months added up, same as the monthly report', async () => {
  const { db, user, latte, table } = setup();
  const reports = await import('../src/logic/reports.ts');
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'cash', received: null }, user);
  const month = currentMonth();
  const r = reports.periodReport(db, reports.shiftMonth(month, -2), month);
  assert.equal(r.months.length, 3);
  assert.equal(r.months[0]!.month, month);                          // newest first
  assert.deepEqual([r.total.revenue, r.total.cash, r.total.orders], [580, 580, 1]);
  assert.equal(r.total.netProfit, reports.monthReport(db, month).netProfit);
});

test('menu: hidden items leave the menu, Dashboard and Settings always stay', async () => {
  const { db } = setup();
  const settings = await import('../src/logic/settings.ts');
  const layout = await import('../src/screens/admin/layout.ts');
  settings.saveSettings(db, { hiddenMenu: 'usage,log,settings' });
  layout.setHiddenMenu(settings.getSettings(db).hiddenMenu);
  const page = layout.adminPage({ title: 'x', section: 'dashboard', body: '' }).toString();
  assert.doesNotMatch(page, /href="\/admin\/usage"/);
  assert.doesNotMatch(page, /href="\/admin\/log"/);
  assert.match(page, /href="\/admin\/settings"/);
  assert.match(page, /href="\/admin\/sales"/);
  layout.setHiddenMenu('');
});

test('bill before payment: items, discount, treat and total, no payment; the order stays open', async () => {
  const { db, user, latte, table } = setup();
  const { renderText } = await import('../src/logic/printing.ts');
  assert.throws(() => orders.printBill(db, table, user), /empty/);
  orders.addItem(db, table, latte);
  orders.addItem(db, table, latte);
  const id = orders.openOrder(db, table)!.items[0]!.id;
  orders.changeTreat(db, id, 1);
  orders.printBill(db, table, user);
  const job = one<{ kind: string; body: string }>(db, "SELECT kind, body FROM print_jobs ORDER BY id DESC LIMIT 1")!;
  assert.equal(job.kind, 'bill');
  const text = renderText(JSON.parse(job.body), 48);
  assert.match(text, /HESAB - ÖDƏNİLMƏYİB/);
  assert.match(text, /^Latte\s+2\s+5\.80\s+11\.60$/m);                                // name, quantity, unit price, line total
  assert.match(text, /^  ikram \(pulsuz\)\s+1\s+5\.80\s+-5\.80$/m);
  assert.match(text, /Y E K U N\s+5 \. 8 0   A Z N/);
  assert.ok((JSON.parse(job.body) as { text?: string; bold?: boolean }[]).some((l) => l.text?.startsWith('  ikram') && l.bold));  // treat line is bold
  assert.doesNotMatch(text, /^(NAĞD|KART|QAYTARILAN)/m);                            // no payment lines
  assert.equal(orders.openOrder(db, table)!.status, 'open');                       // still open
  assert.equal(one<{ n: number }>(db, "SELECT count(*) AS n FROM orders WHERE status = 'paid'")!.n, 0);
});
