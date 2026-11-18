// ─────────────────────────────────────────────────────────────
// TESTS: PIN login, sessions, shifts     npm test
// ─────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, run, one } from '../src/database/db.ts';
import * as auth from '../src/logic/auth.ts';
import * as shifts from '../src/logic/shifts.ts';
import * as orders from '../src/logic/orders.ts';
import { UserError } from '../src/logic/errors.ts';

/** Empty database (no shift yet) with an admin, a cashier, a product and a table. */
function setup() {
  const db = openDb(':memory:');
  const admin = auth.setupFirstAdmin(db, 'Aysel', '1234');
  const cashier = auth.saveUser(db, null, { name: 'Murad', role: 'cashier', pin: '5678', active: true });
  const cat = run(db, "INSERT INTO categories (name) VALUES ('Coffee')").id;
  const latte = run(db, "INSERT INTO products (category_id, name, price) VALUES (?, 'Latte', 580)", cat).id;
  const table = run(db, "INSERT INTO tables (name, kind) VALUES ('Table 1', 'dine_in')").id;
  const staff = run(db, "INSERT INTO tables (name, kind) VALUES ('Staff', 'staff')").id;
  return { db, admin, cashier, latte, table, staff };
}

// ── PIN and sessions ──

test('first run needs setup, then it is done', () => {
  const db = openDb(':memory:');
  assert.equal(auth.needsSetup(db), true);
  auth.setupFirstAdmin(db, 'Aysel', '1234');
  assert.equal(auth.needsSetup(db), false);
  assert.throws(() => auth.setupFirstAdmin(db, 'X', '9999'), /already done/);
});

test('PINs are stored hashed, never as typed', () => {
  const { db, cashier } = setup();
  const stored = one<{ pin_hash: string }>(db, 'SELECT pin_hash FROM users WHERE id = ?', cashier)!.pin_hash;
  assert.ok(!stored.includes('5678'));
});

test('right PIN logs in, wrong PIN does not', () => {
  const { db, cashier } = setup();
  const token = auth.login(db, cashier, '5678');
  assert.equal(auth.userForSession(db, token)?.name, 'Murad');
  assert.throws(() => auth.login(db, cashier, '0000'), /Wrong PIN/);
});

test('five wrong PINs lock the person for a minute', () => {
  const { db, admin } = setup();
  const t0 = 1_000_000;
  for (let i = 0; i < 4; i++) assert.throws(() => auth.login(db, admin, '0000', t0), /Wrong PIN/);
  assert.throws(() => auth.login(db, admin, '0000', t0), /Locked for 1 minute/);
  assert.throws(() => auth.login(db, admin, '1234', t0 + 10_000), /Try again in 50 seconds/);
  assert.ok(auth.login(db, admin, '1234', t0 + 61_000));
});

test('logout ends the session; deactivating a person ends all their sessions', () => {
  const { db, cashier } = setup();
  const a = auth.login(db, cashier, '5678');
  auth.logout(db, a);
  assert.equal(auth.userForSession(db, a), null);
  const b = auth.login(db, cashier, '5678');
  auth.saveUser(db, cashier, { name: 'Murad', role: 'cashier', pin: '', active: false });
  assert.equal(auth.userForSession(db, b), null);
});

test('PIN must be 4–6 digits and the last admin can’t be removed', () => {
  const { db, admin } = setup();
  assert.throws(() => auth.saveUser(db, null, { name: 'X', role: 'cashier', pin: '12', active: true }), /4 to 6 digits/);
  assert.throws(() => auth.saveUser(db, admin, { name: 'Aysel', role: 'cashier', pin: '', active: true }), /at least one active admin/);
});

// ── Shifts ──

test('selling needs an open shift', () => {
  const { db, latte, table } = setup();
  assert.throws(() => orders.addItem(db, table, latte), /Open a shift/);
});

test('only one shift can be open', () => {
  const { db, cashier } = setup();
  shifts.openShift(db, cashier, 5000);
  assert.throws(() => shifts.openShift(db, cashier, 0), /already open/);
});

test('open tables are never lost: they move to the next shift', () => {
  const { db, admin, cashier, latte, table } = setup();
  const first = shifts.openShift(db, cashier, 1500);
  orders.addItem(db, table, latte, cashier);
  shifts.closeShift(db, cashier, 1500, '');
  assert.equal(shifts.shiftSummary(db, first.id).openOrders, 1);

  const second = shifts.openShift(db, admin, 1500);
  const order = orders.openOrder(db, table)!;
  assert.equal(order.shift_id, second.id);
  orders.pay(db, table, { method: 'cash', received: null }, admin);
  assert.equal(shifts.shiftSummary(db, second.id).cash, 580, 'paid in the shift where it was paid');
  assert.equal(shifts.shiftSummary(db, first.id).cash, 0);
});

test('hand over: counted cash and open tables go to the next person', () => {
  const { db, admin, cashier, latte, table } = setup();
  shifts.openShift(db, cashier, 1500);                     // morning: 15.00
  orders.addItem(db, table, latte, cashier);
  const { closed, opened } = shifts.handOver(db, cashier, admin, 11500, 'Noon handover');
  assert.equal(closed.counted_cash, 11500);
  assert.equal(opened.opening_cash, 11500);                // afternoon starts with 115.00
  assert.equal(opened.opened_by, admin);
  assert.equal(orders.openOrder(db, table)!.user_id, admin);
  assert.equal(orders.tablesOverview(db).find((t) => t.id === table)!.owner, 'Aysel');
  assert.throws(() => shifts.handOver(db, admin, admin, 0, ''), /takes over/);
});

test('Z report: expected cash, cashiers, staff and cancellations', () => {
  const { db, admin, cashier, latte, table, staff } = setup();
  const shift = shifts.openShift(db, cashier, 5000); // 50.00 float

  orders.addItem(db, table, latte, cashier);
  orders.addItem(db, table, latte, cashier);
  orders.pay(db, table, { method: 'cash', received: 2000 }, cashier);   // 11.60 cash by Murad
  orders.addItem(db, table, latte, admin);
  orders.pay(db, table, { method: 'card', received: null }, admin);     // 5.80 card by Aysel
  orders.addItem(db, staff, latte, cashier);
  orders.closeStaff(db, staff, cashier);                                // staff, not a sale
  orders.addItem(db, table, latte, cashier);
  orders.voidOrder(db, table, cashier);                                 // cancelled

  const z = shifts.shiftSummary(db, shift.id);
  assert.equal(z.orders, 2);
  assert.equal(z.revenue, 1740);
  assert.equal(z.cash, 1160);
  assert.equal(z.card, 580);
  assert.equal(z.expectedCash, 5000 + 1160);
  assert.equal(z.staffOrders, 1);
  assert.equal(z.voidOrders, 1);
  assert.deepEqual(z.byCashier.map((c) => [c.name, c.revenue]), [['Murad', 1160], ['Aysel', 580]]);

  const closed = shifts.closeShift(db, admin, 6100, 'Short 0.60');
  assert.equal(closed.expected_cash, 6160);
  assert.equal(closed.counted_cash, 6100);
  assert.equal(shifts.currentShift(db), null);
});

test('opening cash must be a valid amount', () => {
  const { db, cashier } = setup();
  assert.throws(() => shifts.openShift(db, cashier, -1), UserError);
});
