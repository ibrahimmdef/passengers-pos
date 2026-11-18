// ─────────────────────────────────────────────────────────────
// TEST HELPERS
// A fresh in-memory database with a cashier and an open shift,
// so tests can sell straight away. Real data is never touched.
// ─────────────────────────────────────────────────────────────
import { openDb, run, type Db } from '../src/database/db.ts';
import { openShift } from '../src/logic/shifts.ts';

export function testDb(): Db {
  const db = openDb(':memory:');
  const cashier = run(db, "INSERT INTO users (name, role) VALUES ('Tester', 'cashier')").id;
  openShift(db, cashier, 0);
  return db;
}
