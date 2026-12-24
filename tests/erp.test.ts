// ─────────────────────────────────────────────────────────────
// TESTS: ERP rules (products, stock, tables, sales report)   npm test
// ─────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { menuTiles, splitKind } from '../src/logic/catalog.ts';
import type { Product } from '../src/logic/types.ts';
import { testDb } from './helpers.ts';
import { run, one, type Db } from '../src/database/db.ts';
import * as orders from '../src/logic/orders.ts';
import * as catalog from '../src/logic/catalog.ts';
import * as stock from '../src/logic/stock.ts';
import * as tablesAdmin from '../src/logic/tables-admin.ts';
import { salesSummary, topProducts, dailySales, ordersInShift, ordersOnDate } from '../src/logic/reports.ts';
import { handOver, closeOverdueShift, openShift, listShifts } from '../src/logic/shifts.ts';
import { businessDate } from '../src/logic/money.ts';
import { UserError } from '../src/logic/errors.ts';

function setup() {
  const db = testDb();
  const cat = run(db, "INSERT INTO categories (name) VALUES ('Coffee')").id;
  const latte = run(db, "INSERT INTO products (category_id, name, price) VALUES (?, 'Latte', 580)", cat).id;
  const cake = run(db, "INSERT INTO products (category_id, name, price, track_stock, stock_qty) VALUES (?, 'Cake', 800, 1, 5)", cat).id;
  const table = run(db, "INSERT INTO tables (name, kind) VALUES ('Table 1', 'dine_in')").id;
  const staff = run(db, "INSERT INTO tables (name, kind) VALUES ('Staff', 'staff')").id;
  return { db, cat, latte, cake, table, staff };
}

const stockOf = (db: Db, id: number) => one<{ stock_qty: number }>(db, 'SELECT stock_qty FROM products WHERE id = ?', id)!.stock_qty;

// ── Products ──

test('new product is added with price in qepik', () => {
  const { db, cat } = setup();
  const id = catalog.saveProduct(db, null, { name: 'Mocha', categoryId: cat, price: 650, sku: 'KF-07', trackStock: false, active: true });
  assert.equal(catalog.getProduct(db, id).price, 650);
});

test('product without a price is refused', () => {
  const { db, cat } = setup();
  assert.throws(() => catalog.saveProduct(db, null, { name: 'X', categoryId: cat, price: null, sku: '', trackStock: false, active: true }), UserError);
});

test('two products cannot share a code', () => {
  const { db, cat } = setup();
  catalog.saveProduct(db, null, { name: 'A', categoryId: cat, price: 100, sku: 'X-1', trackStock: false, active: true });
  assert.throws(() => catalog.saveProduct(db, null, { name: 'B', categoryId: cat, price: 100, sku: 'X-1', trackStock: false, active: true }), /already used/);
});

test('changing a price does not change old receipts', () => {
  const { db, cat, latte, table } = setup();
  orders.addItem(db, table, latte);
  const r = orders.pay(db, table, { method: 'card', received: null });
  catalog.saveProduct(db, latte, { name: 'Latte', categoryId: cat, price: 700, sku: '', trackStock: false, active: true });
  assert.equal(orders.getOrder(db, r.orderId)!.total, 580);
});

// ── Stock ──

test('receive adds, waste takes away, count sets the exact number', () => {
  const { db, cake } = setup();
  stock.moveStock(db, cake, 'receive', 10, 'Supplier');
  assert.equal(stockOf(db, cake), 15);
  stock.moveStock(db, cake, 'waste', 2, '');
  assert.equal(stockOf(db, cake), 13);
  stock.moveStock(db, cake, 'count', 11, '');
  assert.equal(stockOf(db, cake), 11);
  const reasons = stock.stockHistory(db).map((m) => `${m.reason}:${m.qty_delta}`);
  assert.deepEqual(reasons, ['adjust:-2', 'waste:-2', 'purchase:10']);
});

test('cannot waste more than in stock', () => {
  const { db, cake } = setup();
  assert.throws(() => stock.moveStock(db, cake, 'waste', 9, ''), /only 5 in stock/);
});

test('stock change on an uncounted product is refused', () => {
  const { db, latte } = setup();
  assert.throws(() => stock.moveStock(db, latte, 'receive', 3, ''), /not counted/);
});

// ── Tables ──

test('a table with an open order cannot be hidden', () => {
  const { db, latte, table } = setup();
  orders.addItem(db, table, latte);
  assert.throws(() => tablesAdmin.updateTable(db, table, 'Table 1', false), /open order/);
});

test('the Staff table cannot be hidden', () => {
  const { db, staff } = setup();
  assert.throws(() => tablesAdmin.updateTable(db, staff, 'Staff', false), /can’t be hidden/);
});

// ── Sales reports ──

test('sales summary counts paid orders only, never staff use', () => {
  const { db, latte, cake, table, staff } = setup();
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'cash', received: 1000 });
  orders.addItem(db, table, cake);
  orders.pay(db, table, { method: 'card', received: null });
  orders.addItem(db, staff, latte);
  orders.addItem(db, staff, latte);
  orders.closeStaff(db, staff);

  const today = businessDate();
  const s = salesSummary(db, today);
  assert.equal(s.orders, 2);
  assert.equal(s.revenue, 1380);
  assert.equal(s.cash, 580);
  assert.equal(s.card, 800);
  assert.equal(s.average, 690);
  assert.deepEqual(topProducts(db, today).map((p) => [p.name, p.qty]), [['Cake', 1], ['Latte', 1]]);
  const week = dailySales(db, today, 7);
  assert.equal(week.length, 7);
  assert.equal(week[6]!.revenue, 1380);
});

// ── Product codes and who sold it ──

test('product code takes letters from the English category name and counts up', () => {
  const { db, cat } = setup(); // Coffee
  catalog.saveProduct(db, null, { name: 'Espresso', categoryId: cat, price: 300, sku: 'CF-07', trackStock: false, active: true });
  const id = catalog.saveProduct(db, null, { name: 'Mocha', categoryId: cat, price: 650, sku: '', trackStock: false, active: true });
  assert.equal(catalog.getProduct(db, id).sku, 'CF-08');
  assert.equal(catalog.nextSku(db, cat), 'CF-09');

  const add = (name: string) => run(db, 'INSERT INTO categories (name, sort) VALUES (?, 9)', name).id;
  assert.equal(catalog.nextSku(db, add('Cold')), 'CL-01');
  assert.equal(catalog.nextSku(db, add('Cocktails')), 'CK-01');
  assert.equal(catalog.nextSku(db, add('Desserts')), 'DS-01');
  assert.equal(catalog.nextSku(db, add('Tea')), 'TE-01');
});

test('shift orders show who opened and who closed each sale', () => {
  const { db, latte, table } = setup();
  const murad = run(db, "INSERT INTO users (name, role) VALUES ('Murad', 'cashier')").id;
  const aysel = run(db, "INSERT INTO users (name, role) VALUES ('Aysel', 'cashier')").id;
  orders.addItem(db, table, latte, murad);
  orders.pay(db, table, { method: 'cash', received: null }, aysel); // switched user, Aysel took the money
  const shiftId = one<{ shift_id: number }>(db, 'SELECT shift_id FROM orders')!.shift_id;
  const [row] = ordersInShift(db, shiftId);
  assert.equal(row!.opened_by_name, 'Murad');
  assert.equal(row!.closed_by_name, 'Aysel');
  assert.equal(row!.shift_no, 1); // the first shift of the day
});

test('sales show which shift of the day each order belongs to', () => {
  const { db, latte, table } = setup();
  const murad = run(db, "INSERT INTO users (name, role) VALUES ('Murad', 'cashier')").id;
  const aysel = run(db, "INSERT INTO users (name, role) VALUES ('Aysel', 'cashier')").id;
  orders.addItem(db, table, latte, murad);
  orders.pay(db, table, { method: 'cash', received: null }, murad);
  handOver(db, murad, aysel, 0, '');                // shift 1 closes, shift 2 opens for Aysel
  orders.addItem(db, table, latte, aysel);
  orders.pay(db, table, { method: 'cash', received: null }, aysel);
  const rows = ordersOnDate(db, businessDate());
  assert.deepEqual(rows.map((r) => [r.closed_by_name, r.shift_no]), [['Aysel', 2], ['Murad', 1]]);
  assert.equal(rows[0]!.shift_opened_by, 'Aysel');
});

test('a new counted item gets its price, cost, starting stock and supplier in one step', () => {
  const { db, cat } = setup();
  const bakery = run(db, "INSERT INTO suppliers (name) VALUES ('Bakery')").id;
  const id = stock.saveCountedItem(db, null, { name: 'Brownie', categoryId: cat, price: 600, unitCost: 250, startQty: 12, supplierIds: [bakery] });
  const p = catalog.getProduct(db, id);
  assert.deepEqual([p.track_stock, p.stock_qty, p.unit_cost, p.price], [1, 12, 250, 600]);
  assert.ok(p.sku); // code filled in by itself
  assert.equal(stock.stockList(db).find((s) => s.id === id)!.suppliers, 'Bakery');
  assert.equal(stock.stockHistory(db, 10, id)[0]!.note, 'Starting stock');
  // details can be changed later; stock stays
  stock.saveCountedItem(db, id, { name: 'Brownie XL', categoryId: cat, price: 700, unitCost: null, startQty: 0, supplierIds: [], active: true });
  const q = catalog.getProduct(db, id);
  assert.deepEqual([q.name, q.price, q.stock_qty, q.unit_cost, q.sku], ['Brownie XL', 700, 12, 250, p.sku]);
});

// ── The working day ends at 02:00 ──

test('the working day ends at 02:00, not at midnight', () => {
  // Baku is UTC+4: 21:30 UTC = 01:30 in Baku on the 19th → still the 18th
  assert.equal(businessDate(new Date('2026-11-18T21:30:00Z')), '2026-11-18');
  assert.equal(businessDate(new Date('2026-11-18T22:00:00Z')), '2026-11-19'); // 02:00 → new day
  assert.equal(businessDate(new Date('2026-11-18T19:59:00Z')), '2026-11-18'); // 23:59
});

test('a shift left open after 02:00 closes by itself and stays in its day; shift numbers start again', () => {
  const { db, latte, table } = setup();
  const shift = one<{ id: number }>(db, 'SELECT id FROM shifts WHERE closed_at IS NULL')!.id;
  run(db, "UPDATE shifts SET opened_at = '2026-11-18 18:00:00' WHERE id = ?", shift);
  // still the same working day at 01:30 → nothing happens
  assert.equal(closeOverdueShift(db, new Date('2026-11-18T21:30:00Z')), null);
  // 02:01 → closed by itself at 02:00, cash not counted
  const closed = closeOverdueShift(db, new Date('2026-11-18T22:01:00Z'))!;
  assert.equal(closed.closed_at, '2026-11-19 02:00:00');
  assert.equal(closed.counted_cash, null);
  assert.equal(closeOverdueShift(db, new Date('2026-11-18T22:05:00Z')), null); // nothing open any more

  // the morning shift is shift 1 of the new day
  const userId = one<{ id: number }>(db, 'SELECT opened_by AS id FROM shifts WHERE id = ?', shift)!.id;
  const next = openShift(db, userId, 0);
  run(db, "UPDATE shifts SET opened_at = '2026-11-19 09:00:00' WHERE id = ?", next.id);
  orders.addItem(db, table, latte, userId);
  orders.pay(db, table, { method: 'cash', received: null }, userId);
  assert.equal(ordersInShift(db, next.id)[0]!.shift_no, 1);
  // the Shifts page groups them by working day
  const days = listShifts(db).map((s) => [s.work_day, s.shift_no]);
  assert.deepEqual(days, [['2026-11-19', 1], ['2026-11-18', 1]]);
});

test('running low: after a sale only what it used, on close everything low', () => {
  const { db, latte, cake, table } = setup();                       // Cake: 5 pieces
  const milk = run(db, "INSERT INTO ingredients (name, unit, stock_qty, low_level) VALUES ('Milk', 'ml', 300, 200)").id;
  const beans = run(db, "INSERT INTO ingredients (name, unit, stock_qty, low_level) VALUES ('Beans', 'g', 50, 100)").id;
  run(db, 'INSERT INTO recipe_items (product_id, ingredient_id, qty) VALUES (?, ?, 150)', latte, milk);
  const farm = run(db, "INSERT INTO suppliers (name) VALUES ('Milk farm')").id;
  run(db, 'INSERT INTO supplier_items (supplier_id, ingredient_id) VALUES (?, ?)', farm, milk);

  orders.addItem(db, table, latte);
  orders.addItem(db, table, cake);
  orders.addItem(db, table, cake);                                    // Cake 5 → 3 = low
  const { orderId } = orders.pay(db, table, { method: 'card', received: null });
  // Milk 300 → 150 (low); Beans was low already but this sale did not use it
  assert.deepEqual(stock.lowItems(db, orderId), [
    { name: 'Milk', left: '150 ml', supplier: 'Milk farm' },
    { name: 'Cake', left: '3 pcs', supplier: null },
  ]);
  assert.deepEqual(stock.lowItems(db).map((i) => i.name), ['Beans', 'Milk', 'Cake']);
  void beans;
});

test('POS: "Syrup: Vanilla", "Syrup: Caramel" … are one tile; everything else stays single', () => {
  assert.deepEqual(splitKind('Syrup: Vanilla'), { group: 'Syrup', kind: 'Vanilla' });
  assert.equal(splitKind('Latte'), null);
  const names = ['Extra shot', 'Syrup: Caramel', 'Latte', 'Syrup: Vanilla', 'Milk: Oat'];
  const tiles = menuTiles(names.map((name, id) => ({ id, name }) as Product));
  assert.deepEqual(tiles.map((t) => ('product' in t ? t.product.name : `${t.group} (${t.products.length})`)),
    ['Extra shot', 'Syrup (2)', 'Latte', 'Milk: Oat']);   // a group of one is a normal product
});
