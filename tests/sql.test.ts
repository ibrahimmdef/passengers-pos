// ─────────────────────────────────────────────────────────────
// TESTS: ERP → SQL — questions work, changes are impossible     npm test
// ─────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, run } from '../src/database/db.ts';
import { runQuery, tablesAndColumns } from '../src/logic/sql.ts';

test('SQL page: SELECT works, anything that changes data is refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pos-sql-'));
  const path = join(dir, 'test.db');
  const db = openDb(path);
  const cat = run(db, "INSERT INTO categories (name) VALUES ('Coffee')").id;
  run(db, "INSERT INTO products (category_id, name, price) VALUES (?, 'Latte', 580)", cat);

  const r = runQuery('-- price in manat\nSELECT name, price / 100.0 AS azn FROM products', path);
  assert.deepEqual(r.columns, ['name', 'azn']);
  assert.deepEqual(r.rows, [['Latte', 5.8]]);
  assert.ok(tablesAndColumns(path).some((t) => t.name === 'products' && t.columns.includes('price')));

  assert.throws(() => runQuery("DELETE FROM products", path), /Only questions/);
  assert.throws(() => runQuery("UPDATE products SET price = 0", path), /Only questions/);
  assert.throws(() => runQuery("SELECT 1; DELETE FROM products", path), /One query/);
  assert.throws(() => runQuery("WITH x AS (SELECT 1) DELETE FROM products", path), /readonly|SQL error/i);
  assert.throws(() => runQuery('SELECT * FROM nope', path), /SQL error: no such table/);
  assert.equal(runQuery('SELECT count(*) FROM products', path).rows[0]![0], 1);   // still there
  assert.throws(() => runQuery('SELECT name, pin_hash FROM users', path), /PINs/);
  assert.throws(() => runQuery('SELECT * FROM users', path), /columns of users/);
  assert.throws(() => runQuery('SELECT token FROM sessions', path), /PINs/);
  assert.ok(!tablesAndColumns(path).some((t) => t.name === 'sessions'));

  db.close();
  rmSync(dir, { recursive: true, force: true });
});
