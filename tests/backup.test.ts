// ─────────────────────────────────────────────────────────────
// TESTS: a backup can be restored with nothing lost; old files are pruned     npm test
//   Runs the real scripts (backup.ts, restore.ts) on a small database in a temp folder.
// ─────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, run } from '../src/database/db.ts';
import * as orders from '../src/logic/orders.ts';
import { openShift } from '../src/logic/shifts.ts';

const root = join(import.meta.dirname, '..');

function script(name: string, args: string[], env: Record<string, string>) {
  const r = spawnSync(process.execPath, [join(root, 'scripts', name), ...args], {
    encoding: 'utf8', env: { ...process.env, SMTP_HOST: '', BACKUP_MAIL_TO: '', ...env },
  });
  return { ok: r.status === 0, out: r.stdout + r.stderr };
}

/** Every row of every table, to compare two databases */
function everything(path: string): Record<string, unknown[]> {
  const db = new DatabaseSync(path, { readOnly: true });
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[];
  const result = Object.fromEntries(tables.map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}"`).all()]));
  db.close();
  return result;
}

/** A small real database: a product, a paid order, an expense */
function sampleDb(dir: string): string {
  const path = join(dir, 'source.db');
  const db = openDb(path);
  const cashier = run(db, "INSERT INTO users (name, role) VALUES ('Tester', 'cashier')").id;
  openShift(db, cashier, 0);
  const cat = run(db, "INSERT INTO categories (name) VALUES ('Coffee')").id;
  const latte = run(db, 'INSERT INTO products (category_id, name, price) VALUES (?, ?, ?)', cat, 'Latte', 580).id;
  const table = run(db, "INSERT INTO tables (name, kind) VALUES ('T1', 'dine_in')").id;
  orders.addItem(db, table, latte, cashier);
  orders.pay(db, table, { method: 'cash', received: 1000 }, cashier);
  db.close();
  return path;
}

test('backup → restore gives back every row of every table; a wrong password opens nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'backup-'));
  const source = sampleDb(dir);
  const env = { DB_PATH: source, BACKUP_DIR: join(dir, 'bk'), BACKUP_USB_DIR: join(dir, 'usb'), BACKUP_PASSWORD: 'secret' };

  const made = script('backup.ts', ['--quick'], env);
  assert.ok(made.ok, made.out);
  const [file] = readdirSync(join(dir, 'usb'));
  assert.match(file!, /^passengers-\d{4}-\d{2}-\d{2}_\d{4}-q\.db\.gz\.enc$/);

  const restored = join(dir, 'restored.db');
  const back = script('restore.ts', [join(dir, 'usb', file!), restored], env);
  assert.ok(back.ok, back.out);
  assert.match(back.out, /check: ok · 1 paid orders/);
  assert.deepEqual(everything(restored), everything(source));

  const wrong = script('restore.ts', [join(dir, 'usb', file!), join(dir, 'x.db')], { ...env, BACKUP_PASSWORD: 'wrong' });
  assert.ok(!wrong.ok);
  assert.match(wrong.out, /Wrong password/);
});

test('pruning: this computer keeps 30 days + monthly, the USB stick keeps 7 days (quick ones too)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'backup-'));
  const source = sampleDb(dir);
  const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
  const files = [
    `passengers-${day(1)}_1400.db.gz.enc`, `passengers-${day(1)}_1500-q.db.gz.enc`,    // yesterday
    `passengers-${day(5)}_1400.db.gz.enc`, `passengers-${day(5)}_1500-q.db.gz.enc`,    // 5 days ago
    `passengers-${day(10)}_1400.db.gz.enc`, `passengers-${day(10)}_1500-q.db.gz.enc`,  // 10 days ago
  ];
  for (const sub of ['bk', 'usb']) {
    spawnSync('mkdir', ['-p', join(dir, sub)]);
    for (const f of files) writeFileSync(join(dir, sub, f), '');
  }
  const r = script('backup.ts', [], { DB_PATH: source, BACKUP_DIR: join(dir, 'bk'), BACKUP_USB_DIR: join(dir, 'usb'), BACKUP_PASSWORD: 'secret' });
  assert.ok(r.ok, r.out);

  const has = (sub: string, f: string) => readdirSync(join(dir, sub)).includes(f);
  // this computer: full backups of the last 30 days stay, quick ones only 2 days
  assert.ok(has('bk', files[4]!));
  assert.ok(has('bk', files[1]!));
  assert.ok(!has('bk', files[3]!));
  // USB stick: everything of the last 7 days (quick ones too), nothing older
  assert.ok(has('usb', files[2]!) && has('usb', files[3]!));
  assert.ok(!has('usb', files[4]!) && !has('usb', files[5]!));
});
