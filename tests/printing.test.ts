// ─────────────────────────────────────────────────────────────
// TESTS: bar tickets, receipts, X/Z reports, print queue, busy hours     npm test
// ─────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from './helpers.ts';
import { run, all, one, type Db } from '../src/database/db.ts';
import * as orders from '../src/logic/orders.ts';
import * as printing from '../src/logic/printing.ts';
import { saveSettings } from '../src/logic/settings.ts';
import { currentShift, closeShift } from '../src/logic/shifts.ts';
import * as shiftsModule from '../src/logic/shifts.ts';
import { salesByHour, dayReport, workDays } from '../src/logic/reports.ts';
import { businessDate } from '../src/logic/money.ts';
import { toAscii, printable, type Line } from '../src/logic/tickets.ts';

function setup() {
  const db = testDb();
  const cat = run(db, "INSERT INTO categories (name) VALUES ('Coffee')").id;
  const latte = run(db, "INSERT INTO products (category_id, name, price) VALUES (?, 'Latte', 580)", cat).id;
  const mocha = run(db, "INSERT INTO products (category_id, name, price) VALUES (?, 'Mocha', 650)", cat).id;
  const table = run(db, "INSERT INTO tables (name, kind) VALUES ('Table 3', 'dine_in')").id;
  return { db, latte, mocha, table };
}

const jobs = (db: Db) => all<{ kind: string; title: string; body: string }>(db, 'SELECT kind, title, body FROM print_jobs ORDER BY id');
const text = (body: string) => (JSON.parse(body) as Line[]).map((l) => ('text' in l ? l.text : '')).join('\n');

test('"Send to bar" prints only the new items', () => {
  const { db, latte, mocha, table } = setup();
  orders.addItem(db, table, latte);
  orders.addItem(db, table, latte);
  assert.equal(orders.sendToBar(db, table), 2);
  orders.addItem(db, table, mocha);
  assert.equal(orders.sendToBar(db, table), 1);
  const bar = jobs(db).filter((j) => j.kind === 'bar');
  assert.equal(bar.length, 2);
  assert.match(text(bar[0]!.body), /2 x Latte/);
  assert.match(text(bar[1]!.body), /1 x Mocha/);
  assert.doesNotMatch(text(bar[1]!.body), /Latte/);
  assert.throws(() => orders.sendToBar(db, table), /already sent/);
});

test('reducing a sent item prints a CANCEL ticket', () => {
  const { db, latte, table } = setup();
  orders.addItem(db, table, latte);
  orders.addItem(db, table, latte);
  orders.sendToBar(db, table);
  const itemId = orders.openOrder(db, table)!.items[0]!.id;
  orders.changeQty(db, itemId, -1);
  const last = jobs(db).at(-1)!;
  assert.match(text(last.body), /CANCEL[\s\S]*1 x Latte/);
});

test('paying sends what is left to the bar, then prints the receipt', () => {
  const { db, latte, table } = setup();
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'cash', received: 1000 });
  const all2 = jobs(db);
  assert.deepEqual(all2.map((j) => j.kind), ['bar', 'receipt']);
  const receipt = text(all2[1]!.body);
  assert.ok('logo' in (JSON.parse(all2[1]!.body) as Line[])[0]!);              // logo on top
  const bytes = printing.encodeEscPos(JSON.parse(all2[1]!.body) as Line[], 48);
  assert.ok(bytes.includes(Buffer.from([0x1d, 0x76, 0x30, 0, 36, 0, 142, 0])));  // GS v 0: 36 bytes (288 dots) x 142 dots
  saveSettings(db, { printLogo: false, receiptHeader: 'PASSENGERS\nBaku' });
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'card', received: null });
  const noLogo = text(jobs(db).at(-1)!.body);
  assert.match(noLogo, /^PASSENGERS$/m);                                          // first line (large) instead
  assert.match(receipt, /YEKUN\s+5\.80 AZN/);
  assert.match(receipt, /QAYTARILAN\s+4\.20/);
});

test('turning prints off stops them (items are still marked as sent)', () => {
  const { db, latte, table } = setup();
  saveSettings(db, { printBar: false, printReceipt: false });
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'card', received: null });
  assert.equal(jobs(db).length, 0);
});

test('X report while open, Z report only when closed', () => {
  const { db } = setup();
  const shift = currentShift(db)!;
  printing.printShiftReport(db, 'X', shift.id);
  assert.throws(() => printing.printShiftReport(db, 'Z', shift.id), /closed shift/);
  closeShift(db, shift.opened_by, 0, '');
  printing.printShiftReport(db, 'Z', shift.id);
  assert.deepEqual(jobs(db).map((j) => j.kind), ['x_report', 'z_report']);
  saveSettings(db, { printReports: false });
  assert.throws(() => printing.printShiftReport(db, 'Z', shift.id), /turned off/);
});

test('the queue: preview mode marks jobs printed, an unreachable printer marks them failed', async () => {
  const { db } = setup();
  printing.printTestPage(db);
  await printing.processQueue(db);
  assert.equal(one<{ s: string }>(db, 'SELECT status AS s FROM print_jobs')!.s, 'printed');

  saveSettings(db, { receiptPrinterMode: 'network', receiptPrinterTarget: '127.0.0.1:1' });
  printing.printTestPage(db);
  await printing.processQueue(db);
  assert.equal(printing.failedCount(db), 1);
  printing.retry(db);
  assert.equal(printing.failedCount(db), 0);
});

test('ESC/POS bytes start with init and end with a cut; Azerbaijani letters are printed', () => {
  const bytes = printing.encodeEscPos([{ text: 'Hi' }], 48);
  assert.deepEqual([...bytes.subarray(0, 2)], [0x1b, 0x40]);
  assert.deepEqual([...bytes.subarray(-4)], [0x1d, 0x56, 0x42, 0x00]);
  // our own font in one ESC & (" " … "~"), Chinese mode off; Azerbaijani letters in their slots
  const az = printing.encodeEscPos([{ text: printable('Şəkərli çay 5 ₼') }], 48);
  assert.deepEqual([...az.subarray(0, 9)], [0x1b, 0x40, 0x1c, 0x2e, 0x1b, 0x26, 3, 0x20, 0x7e]);
  assert.ok(az.includes(Buffer.from(']{k{rli \\ay 5 AZN')));
  // "Plain letters": e s c in the printer's own font, no font sent
  const plain = printing.encodeEscPos([{ text: 'Şəkərli' }], 48, 'plain');
  assert.ok(plain.includes(Buffer.from('Sekerli')));
  assert.ok(!plain.includes(Buffer.from([0x1b, 0x26])));
  assert.equal(toAscii('Şəkərli çay 5 ₼'), 'Sekerli cay 5 AZN');
  assert.equal(printable('{x} [y] a|b; 5$ ₼'), '(x) (y) a/b, 5USD AZN');
  assert.equal(printable('Caffè Latte ★'), 'Caffe Latte ?');
});

test('bad printer addresses are refused', () => {
  const { db } = setup();
  assert.throws(() => saveSettings(db, { receiptPrinterMode: 'device', receiptPrinterTarget: 'lp0' }), /\/dev\/usb\/lp0/);
  assert.throws(() => saveSettings(db, { receiptPrinterMode: 'network', receiptPrinterTarget: 'http://x' }), /192\.168/);
});

test('busy hours count paid orders per hour', () => {
  const { db, latte, table } = setup();
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'card', received: null });
  const hours = salesByHour(db, businessDate(), 1);
  assert.equal(hours.length, 24);
  assert.equal(hours.reduce((n, h) => n + h.orders, 0), 1);
});

test('a Z report can be printed any time later, even after the next shift opened', () => {
  const { db } = setup();
  const first = currentShift(db)!;
  closeShift(db, first.opened_by, 0, '');
  const { openShift } = shiftsModule;
  openShift(db, first.opened_by, 0);                     // the next shift is already running
  printing.printShiftReport(db, 'Z', first.id);          // …and the old Z still prints
  const z = jobs(db).at(-1)!;
  assert.equal(z.kind, 'z_report');
  assert.match(text(z.body), new RegExp(`Shift ${first.shift_no} - `));
});

test('day report: all shifts of the day together, and everything sold', () => {
  const { db, latte, mocha, table } = setup();
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'cash', received: 580, cardPart: null } as Parameters<typeof orders.pay>[2]);
  closeShift(db, 1, currentShift(db)!.opening_cash + 580, '');
  shiftsModule.openShift(db, 1, 0);
  orders.addItem(db, table, mocha);
  orders.addItem(db, table, latte);
  orders.pay(db, table, { method: 'card', received: null, cardPart: null } as Parameters<typeof orders.pay>[2]);

  const r = dayReport(db, businessDate());
  assert.equal(r.shifts.length, 2);
  assert.equal(r.day.revenue, 580 + 1230);
  assert.equal(r.shifts.reduce((sum, s) => sum + s.revenue, 0), r.day.revenue);
  assert.deepEqual(r.products.map((p) => [p.name, p.qty]), [['Latte', 2], ['Mocha', 1]]);
  assert.deepEqual(workDays(db).map((d) => [d.shifts, d.orders, d.revenue]), [[2, 2, 1810]]);

  printing.printDayReport(db, businessDate());
  const job = jobs(db).at(-1)!;
  assert.match(job.title, /^Day report/);
  assert.match(text(job.body), /SALES AZN +18\.10/);
  assert.match(text(job.body), /2 x Latte +11\.60/);
  // the drawer: shift 1 was exact, then everything it left was gone when shift 2 started
  const left = r.drawer[0]!.counted!;
  assert.deepEqual(r.drawer.map((d) => [d.shift_no, d.between, d.during]), [[1, null, 0], [2, -left, null]]);
  assert.match(text(job.body), new RegExp(`Changed before shift 2 +-${(left / 100).toFixed(2).replace('.', '\\.')}`));
  assert.throws(() => printing.printDayReport(db, '2020-01-01'), /no shift/);
});
