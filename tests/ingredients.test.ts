// ─────────────────────────────────────────────────────────────
// TESTS: ingredients and recipes     npm test
// ─────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from './helpers.ts';
import { run, one, type Db } from '../src/database/db.ts';
import * as orders from '../src/logic/orders.ts';
import * as ing from '../src/logic/ingredients.ts';
import { staffIngredientUsage, currentMonth } from '../src/logic/reports.ts';
import { formatQty } from '../src/logic/units.ts';

/** Latte = 18 g beans + 220 ml milk + 1 cup. Beans 1000 g, milk 500 ml, cups 10. */
function setup() {
  const db = testDb();
  const cat = run(db, "INSERT INTO categories (name) VALUES ('Coffee')").id;
  const latte = run(db, "INSERT INTO products (category_id, name, price) VALUES (?, 'Latte', 580)", cat).id;
  const table = run(db, "INSERT INTO tables (name, kind) VALUES ('Table 1', 'dine_in')").id;
  const staff = run(db, "INSERT INTO tables (name, kind) VALUES ('Staff', 'staff')").id;
  const beans = ing.saveIngredient(db, null, { name: 'Beans', unit: 'g', lowLevel: 500, active: true });
  const milk = ing.saveIngredient(db, null, { name: 'Milk', unit: 'ml', lowLevel: 0, active: true });
  const cup = ing.saveIngredient(db, null, { name: 'Cup', unit: 'pcs', lowLevel: 0, active: true });
  ing.moveIngredient(db, beans, 'receive', 1000, '');
  ing.moveIngredient(db, milk, 'receive', 500, '');
  ing.moveIngredient(db, cup, 'receive', 10, '');
  ing.setRecipeLine(db, latte, beans, 18);
  ing.setRecipeLine(db, latte, milk, 220);
  ing.setRecipeLine(db, latte, cup, 1);
  return { db, latte, table, staff, beans, milk, cup };
}

const qtyOf = (db: Db, id: number) => one<{ stock_qty: number }>(db, 'SELECT stock_qty FROM ingredients WHERE id = ?', id)!.stock_qty;

test('a paid order uses ingredients by recipe × quantity', () => {
  const { db, latte, table, beans, milk, cup } = setup();
  orders.addItem(db, table, latte);
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'card', received: null });
  assert.equal(qtyOf(db, beans), 1000 - 36);
  assert.equal(qtyOf(db, milk), 500 - 440);
  assert.equal(qtyOf(db, cup), 8);
});

test('staff use also takes ingredients and shows in the monthly staff report', () => {
  const { db, latte, staff, beans } = setup();
  orders.addItem(db, staff, latte);
  orders.closeStaff(db, staff);
  assert.equal(qtyOf(db, beans), 982);
  const usage = staffIngredientUsage(db, currentMonth());
  assert.deepEqual(usage.map((u) => [u.name, u.qty]), [['Beans', 18], ['Cup', 1], ['Milk', 220]]);
});

test('a cancelled order does not touch ingredients', () => {
  const { db, latte, table, beans } = setup();
  orders.addItem(db, table, latte);
  orders.voidOrder(db, table);
  assert.equal(qtyOf(db, beans), 1000);
});

test('cancelled after the bar made it: what was sent is waste, new items are not', () => {
  const { db, latte, table, beans, milk } = setup();
  run(db, 'UPDATE ingredients SET cost_per_1000 = 5000 WHERE id = ?', beans);    // 50 ₼ / kg
  orders.addItem(db, table, latte);
  orders.sendToBar(db, table);                                       // 1 latte made
  orders.addItem(db, table, latte);                                  // the 2nd was never sent
  orders.voidOrder(db, table, null, true);
  assert.equal(qtyOf(db, beans), 1000 - 18);
  assert.equal(qtyOf(db, milk), 500 - 220);
  const w = one<{ qty: number; cost: number }>(db, "SELECT sum(qty_delta) AS qty, sum(cost) AS cost FROM ingredient_moves WHERE reason = 'waste' AND ingredient_id = ?", beans)!;
  assert.deepEqual([w.qty, w.cost], [-18, 90]);                      // 18 g × 50 ₼/kg = 0.90
});

test('running out of an ingredient never blocks a sale (stock goes below 0)', () => {
  const { db, latte, table, milk } = setup();
  for (let i = 0; i < 3; i++) orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'cash', received: null });
  assert.equal(qtyOf(db, milk), 500 - 660);
  assert.ok(ing.lowIngredients(db).some((i) => i.name === 'Milk'));
});

test('count sets the exact amount; recipe line 0 removes it', () => {
  const { db, latte, beans, milk } = setup();
  ing.moveIngredient(db, beans, 'count', 750, 'Monthly count');
  assert.equal(qtyOf(db, beans), 750);
  ing.setRecipeLine(db, latte, milk, 0);
  assert.deepEqual(ing.getRecipe(db, latte).map((l) => l.name), ['Beans', 'Cup']);
});

test('ingredient names are unique and need a unit', () => {
  const { db } = setup();
  assert.throws(() => ing.saveIngredient(db, null, { name: 'Beans', unit: 'g', lowLevel: 0, active: true }), /already exists/);
  assert.throws(() => ing.saveIngredient(db, null, { name: 'Sugar', unit: 'kg', lowLevel: 0, active: true }), /unit/);
});

test('friendly quantities', () => {
  assert.equal(formatQty(2400, 'g'), '2.4 kg');
  assert.equal(formatQty(350, 'g'), '350 g');
  assert.equal(formatQty(1500, 'ml'), '1.5 L');
  assert.equal(formatQty(-160, 'ml'), '−160 ml');
  assert.equal(formatQty(12, 'pcs'), '12 pcs');
});
