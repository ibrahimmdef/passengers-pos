// ─────────────────────────────────────────────────────────────
// TESTS: who may see which report, and drawer money between shifts     npm test
// ─────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import formbody from '@fastify/formbody';
import { openDb, run, one } from '../src/database/db.ts';
import * as auth from '../src/logic/auth.ts';
import * as shifts from '../src/logic/shifts.ts';
import { businessDate } from '../src/logic/money.ts';
import { installGuards } from '../src/routes/guards.ts';
import authRoutes from '../src/routes/auth.ts';
import adminRoutes from '../src/routes/admin.ts';

test('reports: staff open and print today only, an admin every day', async () => {
  const db = openDb(':memory:');
  const admin = auth.setupFirstAdmin(db, 'Aysel', '1234');
  const cashier = auth.saveUser(db, null, { name: 'Murad', role: 'cashier', pin: '5678', active: true });
  const old = run(db, `INSERT INTO shifts (opened_by, opening_cash, opened_at, closed_at, closed_by, expected_cash, counted_cash)
    VALUES (?, 0, '2026-01-05 10:00:00', '2026-01-05 20:00:00', ?, 0, 0)`, admin, admin).id;
  const today = shifts.openShift(db, cashier, 0).id;
  shifts.closeShift(db, cashier, 0, '');

  const app = Fastify();
  await app.register(formbody);
  installGuards(app, db);
  await app.register(authRoutes, { db });
  await app.register(adminRoutes, { db });
  const as = (id: number, pin: string) => {
    const cookie = `pos_session=${auth.login(db, id, pin)}`;
    return (method: 'GET' | 'POST', url: string) => app.inject({ method, url, headers: { cookie } });
  };
  const staff = as(cashier, '5678');
  const boss = as(admin, '1234');
  const jobs = () => one<{ n: number }>(db, 'SELECT count(*) AS n FROM print_jobs')!.n;

  for (const url of [`/pos/shift/${old}`, '/pos/day/2026-01-05']) {
    const refused = await staff('GET', url);
    assert.equal(refused.statusCode, 303, url);
    assert.match(refused.headers.location as string, /^\/pos\/reports\?error=/);
    assert.equal((await boss('GET', url)).statusCode, 200, url);
    await staff('POST', `${url}/print`);
  }
  assert.equal(jobs(), 0);                                          // nothing old was printed for staff
  for (const url of [`/pos/shift/${today}`, `/pos/day/${businessDate()}`]) assert.equal((await staff('GET', url)).statusCode, 200, url);

  assert.doesNotMatch((await staff('GET', '/pos/reports')).body, new RegExp(`2026-01-05|/pos/shift/${old}"`));
  assert.match((await boss('GET', '/pos/reports')).body, /2026-01-05/);
  assert.equal((await staff('GET', '/admin/shifts/cash')).statusCode, 303);   // ERP stays closed for staff
  assert.equal((await boss('GET', '/admin/shifts/cash')).statusCode, 200);
  await app.close();
});

test('cash between shifts: taken out in between, short in the shift, not counted', () => {
  const db = openDb(':memory:');
  const u = run(db, "INSERT INTO users (name, role) VALUES ('Tester', 'admin')").id;
  const add = (from: string, to: string | null, opening: number, expected: number | null, counted: number | null) =>
    run(db, 'INSERT INTO shifts (opened_by, opened_at, closed_at, opening_cash, expected_cash, counted_cash) VALUES (?, ?, ?, ?, ?, ?)', u, from, to, opening, expected, counted);
  add('2026-02-28 10:00:00', '2026-02-28 20:00:00', 0, 5200, 5200);
  add('2026-03-01 09:00:00', '2026-03-01 15:00:00', 2000, 5000, 0);       // 32.00 taken before it, then 50.00 missing
  add('2026-03-01 15:00:00', '2026-03-02 02:00:00', 0, 700, null);        // closed by itself
  add('2026-03-02 09:00:00', null, 1000, null, null);
  const rows = shifts.drawerHistory(db, '2026-03');
  assert.deepEqual(rows.map((r) => [r.shift_no, r.left, r.leftCounted, r.opening, r.between, r.during]), [
    [1, 700, false, 1000, 300, null],
    [2, 0, true, 0, 0, null],
    [1, 5200, true, 2000, -3200, -5000],
  ]);
  assert.equal(shifts.drawerHistory(db, '2026-02')[0]!.between, null);    // the first shift ever
});
