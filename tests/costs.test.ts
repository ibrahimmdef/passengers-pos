// ─────────────────────────────────────────────────────────────
// TESTS: purchase costs, cost per portion, gross profit     npm test
// ─────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from './helpers.ts';
import { run, one, type Db } from '../src/database/db.ts';
import * as orders from '../src/logic/orders.ts';
import * as ing from '../src/logic/ingredients.ts';
import * as stock from '../src/logic/stock.ts';
import { productCost, averageCost, marginPercent } from '../src/logic/costs.ts';
import { salesSummary, staffUsage, staffDays, currentMonth } from '../src/logic/reports.ts';
import { businessDate } from '../src/logic/money.ts';
import { costFromInput, costForDisplay } from '../src/logic/units.ts';

/**
 * Latte 5.80 ₼ = 18 g beans + 220 ml milk + 1 cup.
 * Beans 32.00 ₼/kg, milk 2.50 ₼/L, cup 0.15 ₼ each.
 * → 0.576 + 0.55 + 0.15 = 1.276 → 1.28 ₼
 */
function setup() {
  const db = testDb();
  const cat = run(db, "INSERT INTO categories (name) VALUES ('Coffee')").id;
  const latte = run(db, "INSERT INTO products (category_id, name, price) VALUES (?, 'Latte', 580)", cat).id;
  const cake = run(db, "INSERT INTO products (category_id, name, price, track_stock, stock_qty) VALUES (?, 'Cake', 800, 1, 0)", cat).id;
  const table = run(db, "INSERT INTO tables (name, kind) VALUES ('Table 1', 'dine_in')").id;
  const staff = run(db, "INSERT INTO tables (name, kind) VALUES ('Staff', 'staff')").id;
  const beans = ing.saveIngredient(db, null, { name: 'Beans', unit: 'g', lowLevel: 0, active: true });
  const milk = ing.saveIngredient(db, null, { name: 'Milk', unit: 'ml', lowLevel: 0, active: true });
  const cup = ing.saveIngredient(db, null, { name: 'Cup', unit: 'pcs', lowLevel: 0, active: true });
  ing.moveIngredient(db, beans, 'receive', 1000, '', 3200);  // 1 kg for 32.00
  ing.moveIngredient(db, milk, 'receive', 10000, '', 2500);  // 10 L for 25.00
  ing.moveIngredient(db, cup, 'receive', 100, '', 1500);     // 100 cups for 15.00
  ing.setRecipeLine(db, latte, beans, 18);
  ing.setRecipeLine(db, latte, milk, 220);
  ing.setRecipeLine(db, latte, cup, 1);
  stock.moveStock(db, cake, 'receive', 10, '', 2500);         // 10 cakes for 25.00
  return { db, latte, cake, table, staff, beans, milk, cup };
}

const ingCost = (db: Db, id: number) => one<{ c: number }>(db, 'SELECT cost_per_1000 AS c FROM ingredients WHERE id = ?', id)!.c;

test('receiving with the amount paid sets the cost', () => {
  const { db, beans, milk, cup, cake } = setup();
  assert.equal(ingCost(db, beans), 3200);   // 32.00 ₼ per kg
  assert.equal(ingCost(db, milk), 250);     // 2.50 ₼ per L
  assert.equal(costForDisplay(ingCost(db, cup), 'pcs'), 15); // 0.15 ₼ per cup
  assert.equal(one<{ c: number }>(db, 'SELECT unit_cost AS c FROM products WHERE id = ?', cake)!.c, 250);
});

test('cost per portion follows the recipe', () => {
  const { db, latte } = setup();
  const cost = productCost(db, latte);
  assert.equal(cost.total, 128);
  assert.equal(cost.incomplete, false);
  assert.equal(marginPercent(580, cost.total), 78);
});

test('a new delivery at a different price gives a weighted average', () => {
  const { db, beans } = setup();
  // 1000 g at 32.00/kg in stock + 1000 g bought for 36.00 → 34.00/kg
  ing.moveIngredient(db, beans, 'receive', 1000, '', 3600);
  assert.equal(ingCost(db, beans), 3400);
  assert.equal(averageCost(-50, 3000, 1000, 3600, 1000), 3600, 'stock below zero counts as zero');
});

test('gross profit counts paid orders only and freezes the cost', () => {
  const { db, latte, cake, table, staff, beans } = setup();
  orders.addItem(db, table, latte);
  orders.addItem(db, table, cake);
  orders.pay(db, table, { method: 'card', received: null });
  orders.addItem(db, staff, latte);
  orders.closeStaff(db, staff);

  // a later price rise must not change today's profit
  ing.saveIngredient(db, beans, { name: 'Beans', unit: 'g', lowLevel: 0, active: true, costPer1000: 9900 });

  const s = salesSummary(db, businessDate());
  assert.equal(s.revenue, 1380);
  assert.equal(s.cost, 128 + 250);
  assert.equal(s.profit, 1380 - 378);
  assert.equal(s.itemsWithoutCost, 0);
  assert.equal(staffUsage(db, currentMonth()).totals.cost, 128, 'staff cost is shown separately, never in profit');
  const [day] = staffDays(db, currentMonth());
  assert.deepEqual({ date: day!.date, qty: day!.qty, cost: day!.cost }, { date: businessDate(), qty: 1, cost: 128 });
});

test('items sold without a cost are flagged', () => {
  const { db, table } = setup();
  const cat = one<{ id: number }>(db, 'SELECT id FROM categories')!.id;
  const water = run(db, "INSERT INTO products (category_id, name, price) VALUES (?, 'Water', 200)", cat).id;
  orders.addItem(db, table, water);
  orders.pay(db, table, { method: 'cash', received: null });
  assert.equal(salesSummary(db, businessDate()).itemsWithoutCost, 1);
});

test('paid amount is refused for waste', () => {
  const { db, beans } = setup();
  assert.throws(() => ing.moveIngredient(db, beans, 'waste', 10, '', 100), /only for received/);
});

test('cost input per piece is stored per 1000', () => {
  assert.equal(costFromInput(15, 'pcs'), 15000);
  assert.equal(costFromInput(3200, 'g'), 3200);
});
