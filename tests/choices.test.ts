// ─────────────────────────────────────────────────────────────
// TESTS: Lemonade — the guest chooses the syrups     npm test
// ─────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from './helpers.ts';
import { run, one, type Db } from '../src/database/db.ts';
import * as orders from '../src/logic/orders.ts';
import * as ing from '../src/logic/ingredients.ts';
import { saveChoices, choiceOptions, choicesOf } from '../src/logic/choices.ts';
import { productCost } from '../src/logic/costs.ts';
import { removeIngredient } from '../src/logic/remove.ts';
import { lowItems } from '../src/logic/stock.ts';

/** Lemonade 7.00 = 200 ml sparkling water + 2 syrups of 25 ml. Mango 20 ₼/L, Kiwi 10 ₼/L, water 1 ₼/L. */
function setup() {
  const db = testDb();
  const cat = run(db, "INSERT INTO categories (name) VALUES ('Cold')").id;
  const lemonade = run(db, "INSERT INTO products (category_id, name, price) VALUES (?, 'Lemonade', 700)", cat).id;
  const table = run(db, "INSERT INTO tables (name, kind) VALUES ('Table 1', 'dine_in')").id;
  const make = (name: string, cost: number, lowLevel = 0) => {
    const id = ing.saveIngredient(db, null, { name, unit: 'ml', lowLevel, active: true });
    ing.moveIngredient(db, id, 'receive', 1000, '', cost);
    return id;
  };
  const water = make('Sparkling water', 100);
  const mango = make('Mango syrup', 2000);
  const kiwi = make('Kiwi syrup', 1000, 990);
  const milk = make('Milk', 200);
  ing.setRecipeLine(db, lemonade, water, 200);
  return { db, lemonade, table, water, mango, kiwi, milk };
}
const left = (db: Db, id: number) => one<{ stock_qty: number }>(db, 'SELECT stock_qty FROM ingredients WHERE id = ?', id)!.stock_qty;
const barTexts = (db: Db) => JSON.stringify(one<{ ticket: string }>(db, "SELECT * FROM print_jobs WHERE kind = 'bar' ORDER BY id DESC LIMIT 1") ?? {});

test('the chosen syrups leave stock and count in the cost; each combination is its own line', () => {
  const { db, lemonade, table, water, mango, kiwi, milk } = setup();
  assert.deepEqual(choiceOptions(db, lemonade).map((o) => [o.name, o.on]), [['Kiwi', true], ['Mango', true]]);   // syrups only, no milk
  saveChoices(db, lemonade, 2, 25, [mango, kiwi]);
  assert.equal(productCost(db, lemonade).total, 95);                  // water 0.20 + 50 ml at the average 15 ₼/L

  orders.addItem(db, table, lemonade, null, [mango, kiwi]);
  orders.addItem(db, table, lemonade, null, [kiwi, mango]);           // the order of tapping doesn't matter
  orders.addItem(db, table, lemonade, null, [mango, mango]);
  const order = orders.openOrder(db, table)!;
  assert.deepEqual(order.items.map((i) => [i.choice, i.qty]), [['Kiwi 25 ml + Mango 25 ml', 2], ['Mango 50 ml', 1]]);
  orders.changeQty(db, order.items[0]!.id, 1);                        // + on the line keeps the choice
  orders.pay(db, table, { method: 'cash', received: null });

  assert.equal(left(db, water), 1000 - 4 * 200);
  assert.equal(left(db, kiwi), 1000 - 3 * 25);
  assert.equal(left(db, mango), 1000 - 3 * 25 - 50);
  assert.equal(left(db, milk), 1000);
  const paid = orders.getOrder(db, order.id)!;
  assert.equal(paid.total, 2800);
  assert.deepEqual(paid.items.map((i) => i.unit_cost), [95, 120]);
  assert.deepEqual(lowItems(db, order.id).map((i) => i.name), ['Kiwi syrup']);
});

test('the number and the list are checked; a cancelled made drink is waste with its syrups', () => {
  const { db, lemonade, table, mango, kiwi, milk } = setup();
  assert.throws(() => saveChoices(db, lemonade, 2, 25, []), /at least one/);
  assert.throws(() => saveChoices(db, lemonade, 2, 0, [mango]), /how much/);
  saveChoices(db, lemonade, 2, 25, [mango, kiwi]);
  for (const wrong of [[], [mango], [mango, kiwi, kiwi], [mango, milk]]) {
    assert.throws(() => orders.addItem(db, table, lemonade, null, wrong), orders.UserError);
  }
  assert.equal(orders.openOrder(db, table), null);                    // a refused choice leaves no empty order

  orders.addItem(db, table, lemonade, null, [mango, kiwi]);
  orders.sendToBar(db, table);
  orders.voidOrder(db, table, null, true);
  assert.equal(left(db, mango), 975);

  removeIngredient(db, kiwi);
  assert.deepEqual(choicesOf(db, lemonade).map((c) => c.name), ['Mango']);
  saveChoices(db, lemonade, 0, 0, []);                                // off: sold like any other drink
  orders.addItem(db, table, lemonade);
  assert.equal(orders.openOrder(db, table)!.items[0]!.choice, '');
});

test('the bar ticket and the receipt say what is inside', () => {
  const { db, lemonade, table, mango, kiwi } = setup();
  saveChoices(db, lemonade, 2, 25, [mango, kiwi]);
  orders.addItem(db, table, lemonade, null, [mango, kiwi]);
  orders.sendToBar(db, table);
  orders.printBill(db, table, null);
  const bill = JSON.stringify(one(db, "SELECT * FROM print_jobs WHERE kind = 'bill'"));
  assert.match(bill, /Kiwi 25 ml \+ Mango 25 ml/);
  assert.match(barTexts(db), /Kiwi 25 ml/);
});
