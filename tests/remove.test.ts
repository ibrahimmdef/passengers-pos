// ─────────────────────────────────────────────────────────────
// TESTS: Remove buttons — deleted if never used, otherwise hidden     npm test
// ─────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from './helpers.ts';
import { run, one, type Db } from '../src/database/db.ts';
import * as orders from '../src/logic/orders.ts';
import * as ing from '../src/logic/ingredients.ts';
import * as remove from '../src/logic/remove.ts';
import { currentShift } from '../src/logic/shifts.ts';

const exists = (db: Db, table: string, id: number) => Boolean(one(db, `SELECT 1 FROM ${table} WHERE id = ?`, id));
const active = (db: Db, table: string, id: number) => one<{ active: number }>(db, `SELECT active FROM ${table} WHERE id = ?`, id)!.active;

function setup() {
  const db = testDb();
  const cat = run(db, "INSERT INTO categories (name) VALUES ('Coffee')").id;
  const latte = run(db, "INSERT INTO products (category_id, name, price) VALUES (?, 'Latte', 580)", cat).id;
  const table = run(db, "INSERT INTO tables (name, kind) VALUES ('Table 1', 'dine_in')").id;
  return { db, cat, latte, table, me: currentShift(db)!.opened_by };
}

test('a product never sold is deleted; a sold one is hidden', () => {
  const { db, cat, latte, table } = setup();
  const typo = run(db, "INSERT INTO products (category_id, name, price) VALUES (?, 'Lattte', 580)", cat).id;
  assert.equal(remove.removeProduct(db, typo), 'deleted');
  assert.equal(exists(db, 'products', typo), false);
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'cash', received: null });
  assert.equal(remove.removeProduct(db, latte), 'hidden');
  assert.equal(active(db, 'products', latte), 0);
});

test('category: not while products are on the menu; then hidden (has products) or deleted (empty)', () => {
  const { db, cat, latte } = setup();
  assert.throws(() => remove.removeCategory(db, cat), /on the menu/);
  run(db, 'UPDATE products SET active = 0 WHERE id = ?', latte);
  assert.equal(remove.removeCategory(db, cat), 'hidden');
  const empty = run(db, "INSERT INTO categories (name) VALUES ('Tea')").id;
  assert.equal(remove.removeCategory(db, empty), 'deleted');
});

test('ingredient: not while in a recipe on the menu; with history it is hidden', () => {
  const { db, latte } = setup();
  const milk = ing.saveIngredient(db, null, { name: 'Milk', unit: 'ml', lowLevel: 0, active: true });
  ing.setRecipeLine(db, latte, milk, 200);
  assert.throws(() => remove.removeIngredient(db, milk), /recipe of Latte/);
  ing.setRecipeLine(db, latte, milk, 0);
  ing.moveIngredient(db, milk, 'receive', 1000, '');
  assert.equal(remove.removeIngredient(db, milk), 'hidden');
  const unused = ing.saveIngredient(db, null, { name: 'Syrup', unit: 'ml', lowLevel: 0, active: true });
  assert.equal(remove.removeIngredient(db, unused), 'deleted');
});

test('people: not yourself, not the last admin; with history hidden', () => {
  const { db, me } = setup();
  assert.throws(() => remove.removeUser(db, me, me), /yourself/);
  const newbie = run(db, "INSERT INTO users (name, role) VALUES ('Newbie', 'cashier')").id;
  assert.equal(remove.removeUser(db, newbie, me), 'deleted');
  const boss = run(db, "INSERT INTO users (name, role, pin_hash) VALUES ('Boss', 'admin', 'x')").id;
  assert.throws(() => remove.removeUser(db, boss, null), /at least one active admin/);
  assert.equal(remove.removeUser(db, me, boss), 'hidden');           // the cashier opened a shift: history
  assert.equal(active(db, 'users', me), 0);
});

test('tables: the last Takeaway and Staff stay; open order blocks; used → hidden, unused → deleted', () => {
  const { db, latte, table } = setup();
  const takeaway = run(db, "INSERT INTO tables (name, kind) VALUES ('Takeaway', 'takeaway')").id;
  assert.throws(() => remove.removeTable(db, takeaway), /At least one Takeaway/);
  orders.addItem(db, table, latte);
  assert.throws(() => remove.removeTable(db, table), /open order/);
  orders.pay(db, table, { method: 'card', received: null });
  assert.equal(remove.removeTable(db, table), 'hidden');
  const spare = run(db, "INSERT INTO tables (name, kind) VALUES ('Spare', 'dine_in')").id;
  assert.equal(remove.removeTable(db, spare), 'deleted');
});

test('supplier with no deliveries or payments is deleted', () => {
  const { db } = setup();
  const s = run(db, "INSERT INTO suppliers (name) VALUES ('Milk farm')").id;
  assert.equal(remove.removeSupplier(db, s), 'deleted');
});
