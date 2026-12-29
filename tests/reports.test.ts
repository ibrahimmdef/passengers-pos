// ─────────────────────────────────────────────────────────────
// TESTS: sales by type, daily profit / loss, waste value     npm test
// ─────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from './helpers.ts';
import { run } from '../src/database/db.ts';
import * as orders from '../src/logic/orders.ts';
import * as ing from '../src/logic/ingredients.ts';
import * as stock from '../src/logic/stock.ts';
import { salesByType, dailyResults, monthReport, periodReport, currentMonth } from '../src/logic/reports.ts';
import { monthMoney } from '../src/logic/expenses.ts';
import { currentShift, shiftSummary, closeShift, openShift } from '../src/logic/shifts.ts';
import { businessDate } from '../src/logic/money.ts';

/** Latte 5.80 costs 1.00 (100 g "mix" at 10.00/kg). Cake 8.00 costs 2.50. */
function setup() {
  const db = testDb();
  const cat = run(db, "INSERT INTO categories (name) VALUES ('All')").id;
  const latte = run(db, "INSERT INTO products (category_id, name, price) VALUES (?, 'Latte', 580)", cat).id;
  const cake = run(db, "INSERT INTO products (category_id, name, price, track_stock, stock_qty) VALUES (?, 'Cake', 800, 1, 0)", cat).id;
  const floor = run(db, "INSERT INTO tables (name, kind) VALUES ('Table 1', 'dine_in')").id;
  const takeaway = run(db, "INSERT INTO tables (name, kind) VALUES ('Takeaway', 'takeaway')").id;
  const staff = run(db, "INSERT INTO tables (name, kind) VALUES ('Staff', 'staff')").id;
  const mix = ing.saveIngredient(db, null, { name: 'Mix', unit: 'g', lowLevel: 0, active: true });
  ing.moveIngredient(db, mix, 'receive', 5000, '', 5000); // 5 kg for 50.00 → 10.00 per kg
  ing.setRecipeLine(db, latte, mix, 100);
  stock.moveStock(db, cake, 'receive', 10, '', 2500);      // 2.50 each
  return { db, latte, cake, floor, takeaway, staff, mix };
}

test('sales are split into floor and takeaway; staff is counted apart', () => {
  const { db, latte, cake, floor, takeaway, staff } = setup();
  orders.addItem(db, floor, cake);
  orders.pay(db, floor, { method: 'card', received: null });
  orders.addItem(db, takeaway, latte);
  orders.addItem(db, takeaway, latte);
  orders.pay(db, takeaway, { method: 'cash', received: null });
  orders.addItem(db, staff, latte);
  orders.closeStaff(db, staff);

  const t = salesByType(db, businessDate());
  assert.deepEqual(t.floor, { orders: 1, revenue: 800, profit: 550 });
  assert.deepEqual(t.takeaway, { orders: 1, revenue: 1160, profit: 960 });
  assert.deepEqual(t.staff, { orders: 1, items: 1, menuValue: 580, cost: 100 });
});

test('waste is valued at the current cost and lowers the month, not the day', () => {
  const { db, latte, cake, floor, mix } = setup();
  orders.addItem(db, floor, latte);
  orders.pay(db, floor, { method: 'cash', received: null }); // +5.80, cost 1.00
  ing.moveIngredient(db, mix, 'waste', 200, 'Spilled');      // 200 g × 10.00/kg = 2.00 lost
  stock.moveStock(db, cake, 'waste', 1, 'Dropped');          // 2.50 lost

  const today = dailyResults(db, businessDate(), 7)[0]!;
  assert.equal(today.revenue, 580);
  assert.equal(today.cost, 100);
  assert.equal(today.grossProfit, 480);
  assert.equal(today.waste, 450);
  assert.equal(today.result, 480);
  const month = monthReport(db, currentMonth());
  assert.equal(month.losses.waste, 450);
  assert.equal(month.goodsProfit, 30);
});

test('a month with more waste than profit is a loss', () => {
  const { db, cake } = setup();
  stock.moveStock(db, cake, 'waste', 4, 'Expired'); // 10.00 lost, no sales
  assert.equal(monthReport(db, currentMonth()).netProfit, -1000);
});

test('money missing or extra when a shift is counted changes the net profit; an uncounted shift does not', () => {
  const { db, latte, floor } = setup();
  const user = currentShift(db)!.opened_by;
  orders.addItem(db, floor, latte);
  orders.pay(db, floor, { method: 'cash', received: null }); // profit 4.80
  const expected = shiftSummary(db, currentShift(db)!.id).expectedCash;
  assert.equal(monthReport(db, currentMonth()).netProfit, 480);

  closeShift(db, user, expected - 500, '');                  // 5.00 missing
  openShift(db, user, 5000);
  closeShift(db, user, 5300, '');                            // 3.00 extra
  openShift(db, user, 0);                                    // 53.00 went to the safe: not a loss
  const month = monthReport(db, currentMonth());
  assert.deepEqual(month.drawer, { missing: 500, extra: 300, total: -200 });
  assert.equal(month.goodsProfit, 480);
  assert.equal(month.netProfit, 280);
  assert.equal(monthMoney(db, currentMonth()).left, 580 - 200);
  assert.equal(periodReport(db, currentMonth(), currentMonth()).total.netProfit, 280);

  run(db, "UPDATE shifts SET counted_cash = NULL");          // nobody counted
  assert.equal(monthReport(db, currentMonth()).netProfit, 480);
});

test('staff use is never a sale, but its cost lowers the profit', () => {
  const { db, latte, staff } = setup();
  orders.addItem(db, staff, latte);
  orders.closeStaff(db, staff);
  const today = dailyResults(db, businessDate(), 7)[0]!;
  assert.equal(today.revenue, 0);
  assert.equal(today.staffCost, 100);
  assert.equal(today.result, -100);
  const month = monthReport(db, currentMonth());
  assert.equal(month.totals.revenue, 0);
  assert.equal(month.losses.staff, 100);
  assert.equal(month.netProfit, -100);
});

test('seven days are returned, newest first, with empty days as zero', () => {
  const { db } = setup();
  const days = dailyResults(db, '2026-11-18', 7);
  assert.equal(days.length, 7);
  assert.equal(days[0]!.date, '2026-11-18');
  assert.equal(days[6]!.date, '2026-11-12');
  assert.equal(days[3]!.revenue, 0);
});

test('waste written at 00:30 counts for the working day before (the day ends at 02:00)', () => {
  const { db, cake } = setup();
  stock.moveStock(db, cake, 'waste', 1, 'Dropped');
  run(db, "UPDATE stock_moves SET created_at = '2026-11-19 00:30:00' WHERE reason = 'waste'");
  assert.equal(dailyResults(db, '2026-11-18', 1)[0]!.waste, 250);
  assert.equal(dailyResults(db, '2026-11-19', 1)[0]!.waste, 0);
});
