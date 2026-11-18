// ─────────────────────────────────────────────────────────────
// TESTS: do the order rules work?     npm test
// Each test uses a fresh in-memory database — real data is never touched.
// ─────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from './helpers.ts';
import { run, one, type Db } from '../src/database/db.ts';
import * as orders from '../src/logic/orders.ts';
import { staffUsage, currentMonth } from '../src/logic/reports.ts';
import { azn, parseAzn } from '../src/logic/money.ts';

/** Small test database: 1 coffee (not counted), 1 dessert (stock 2), 3 tables. */
function setup() {
  const db = testDb();
  const cat = run(db, "INSERT INTO categories (name) VALUES ('Test')").id;
  const latte = run(db, "INSERT INTO products (category_id, name, price) VALUES (?, 'Latte', 580)", cat).id;
  const cake = run(db, "INSERT INTO products (category_id, name, price, track_stock, stock_qty) VALUES (?, 'Cake', 800, 1, 2)", cat).id;
  const table = run(db, "INSERT INTO tables (name, kind) VALUES ('Table 1', 'dine_in')").id;
  const takeaway = run(db, "INSERT INTO tables (name, kind) VALUES ('Takeaway', 'takeaway')").id;
  const staff = run(db, "INSERT INTO tables (name, kind) VALUES ('Staff', 'staff')").id;
  return { db, latte, cake, table, takeaway, staff };
}

const stockOf = (db: Db, productId: number) =>
  one<{ stock_qty: number }>(db, 'SELECT stock_qty FROM products WHERE id = ?', productId)!.stock_qty;

test('adding a product opens an order on the table and sums the total', () => {
  const { db, latte, table } = setup();
  orders.addItem(db, table, latte);
  orders.addItem(db, table, latte);
  const order = orders.openOrder(db, table)!;
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0]!.qty, 2);
  assert.equal(order.total, 1160);
});

test('each table has its own order', () => {
  const { db, latte, table, takeaway } = setup();
  orders.addItem(db, table, latte);
  orders.addItem(db, takeaway, latte);
  assert.notEqual(orders.openOrder(db, table)!.id, orders.openOrder(db, takeaway)!.id);
});

test('removing the last item frees the table', () => {
  const { db, latte, table } = setup();
  orders.addItem(db, table, latte);
  const itemId = orders.openOrder(db, table)!.items[0]!.id;
  orders.changeQty(db, itemId, -1);
  assert.equal(orders.openOrder(db, table), null);
});

test('cash payment gives change and closes the order', () => {
  const { db, latte, table } = setup();
  orders.addItem(db, table, latte);
  const result = orders.pay(db, table, { method: 'cash', received: 1000 });
  assert.equal(result.change, 420);
  assert.equal(orders.openOrder(db, table), null);
  assert.equal(orders.getOrder(db, result.orderId)!.status, 'paid');
});

test('cash less than total is refused', () => {
  const { db, latte, table } = setup();
  orders.addItem(db, table, latte);
  assert.throws(() => orders.pay(db, table, { method: 'cash', received: 100 }), orders.UserError);
});

test('cannot add more than stock', () => {
  const { db, cake, table } = setup();
  orders.addItem(db, table, cake);
  orders.addItem(db, table, cake);
  assert.throws(() => orders.addItem(db, table, cake), /only 2 left/);
});

test('sale takes from stock', () => {
  const { db, cake, table } = setup();
  orders.addItem(db, table, cake);
  orders.pay(db, table, { method: 'card', received: null });
  assert.equal(stockOf(db, cake), 1);
});

test('staff table cannot be paid', () => {
  const { db, latte, staff } = setup();
  orders.addItem(db, staff, latte);
  assert.throws(() => orders.pay(db, staff, { method: 'cash', received: null }), orders.UserError);
});

test('staff use takes from stock but is not a sale', () => {
  const { db, cake, latte, staff } = setup();
  orders.addItem(db, staff, cake);
  orders.addItem(db, staff, latte);
  const result = orders.closeStaff(db, staff);

  assert.equal(stockOf(db, cake), 1);
  assert.equal(orders.getOrder(db, result.orderId)!.status, 'staff');
  const paid = one<{ n: number }>(db, "SELECT count(*) AS n FROM orders WHERE status = 'paid'")!.n;
  assert.equal(paid, 0, 'staff use must never appear as a paid sale');
});

test('monthly staff report counts staff items only', () => {
  const { db, cake, latte, table, staff } = setup();
  orders.addItem(db, staff, latte);
  orders.addItem(db, staff, latte);
  orders.closeStaff(db, staff);
  orders.addItem(db, table, cake); // regular sale — must not show up in the report
  orders.pay(db, table, { method: 'card', received: null });

  const report = staffUsage(db, currentMonth());
  assert.equal(report.totals.qty, 2);
  assert.equal(report.products.length, 1);
  assert.equal(report.products[0]!.name, 'Latte');
});

test('money format and parsing', () => {
  assert.equal(azn(1840), '18.40 ₼');
  assert.equal(azn(124050), '1,240.50 ₼');
  assert.equal(parseAzn('18,40'), 1840);
  assert.equal(parseAzn('20'), 2000);
  assert.equal(parseAzn('abc'), null);
});
