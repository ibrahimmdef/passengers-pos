// ─────────────────────────────────────────────────────────────
// DEMO DATABASE   npm run demo   →  data/demo.db   (open it with: npm run dev:demo)
//
//   Makes a separate database with about 3½ months of made-up café life, so every
//   report has something to show. Your real database (data/passengers.db) is never touched.
//
//   From 1 August to today, every day goes through the real POS rules:
//     • morning shift → hand over → evening shift → close (with small cash differences)
//     • 60–120 orders a day (more at weekends; iced drinks in summer, cocktails in the evening)
//       cash / card / cash + card, some discounts, a few treats, rare cancellations
//     • staff drinks every day, POS cash outs now and then
//     • suppliers bring beans, milk, cups, desserts … when stock runs low (some paid later)
//     • waste, a stock count at the end of each month
//     • rent, utilities, internet and salaries (this month: some still to pay), repairs, cleaning
//   Today: the morning shift is still open, with two tables not paid yet.
//
//   Running it again makes a fresh demo database. Demo PINs are in README.md.
// ─────────────────────────────────────────────────────────────
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { openDb, tx, one, all, run, type Db } from '../src/database/db.ts';
import { hashPin } from '../src/logic/auth.ts';
import { businessDate } from '../src/logic/money.ts';
import { saveSettings } from '../src/logic/settings.ts';
import * as orders from '../src/logic/orders.ts';
import * as shifts from '../src/logic/shifts.ts';
import * as suppliers from '../src/logic/suppliers.ts';
import * as expenses from '../src/logic/expenses.ts';
import * as payroll from '../src/logic/payroll.ts';
import { moveIngredient } from '../src/logic/ingredients.ts';
import { moveStock } from '../src/logic/stock.ts';

const DEMO = resolve(import.meta.dirname, '../data/demo.db');
const START = '2026-08-01';

// ── a fresh demo file, filled with the sample menu first ──
for (const f of [DEMO, `${DEMO}-wal`, `${DEMO}-shm`]) rmSync(f, { force: true });
const seeded = spawnSync(process.execPath, [resolve(import.meta.dirname, 'seed.ts')], { env: { ...process.env, DB_PATH: DEMO }, stdio: 'inherit' });
if (seeded.status !== 0) process.exit(1);
const db = openDb(DEMO);

// ── a random generator that gives the same demo every time ──
let seed = 20260801;
const rnd = () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const chance = (p: number) => rnd() < p;
const pick = <T>(list: T[]): T => list[Math.floor(rnd() * list.length)]!;
const weighted = <T>(list: [T, number][]): T => {
  let r = rnd() * list.reduce((s, [, w]) => s + w, 0);
  for (const [v, w] of list) if ((r -= w) <= 0) return v;
  return list[list.length - 1]![0];
};
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const id = (sql: string, ...args: (string | number)[]) => one<{ id: number }>(db, sql, ...args)!.id;
const maxId = (table: string) => one<{ n: number }>(db, `SELECT coalesce(max(id), 0) AS n FROM ${table}`)!.n;

// ══ Setup: people, cocktails, suppliers, monthly payments ══
const pin = (p: string) => hashPin(p);
const ADMIN = id("SELECT id FROM users WHERE role = 'admin'");
run(db, 'UPDATE users SET pin_hash = ? WHERE id = ?', pin('1111'), ADMIN);
const AYSEL = id("SELECT id FROM users WHERE role = 'cashier'");
run(db, "UPDATE users SET name = 'Aysel', pin_hash = ? WHERE id = ?", pin('2222'), AYSEL);
const MURAD = run(db, "INSERT INTO users (name, role, pin_hash) VALUES ('Murad', 'cashier', ?)", pin('3333')).id;
const LEYLA = run(db, "INSERT INTO users (name, role, pin_hash) VALUES ('Leyla', 'cashier', ?)", pin('4444')).id;
saveSettings(db, { printBar: false, printReceipt: false, printReports: false });

// cocktails and lemonade get recipes too, so every drink has a cost
const NEW_INGREDIENTS: [name: string, unit: 'g' | 'ml' | 'pcs', stock: number, low: number, costPer1000: number][] = [
  ['Vodka', 'ml', 3000, 700, 1600], ['Coffee liqueur', 'ml', 2000, 500, 2400], ['Blue curacao', 'ml', 1500, 300, 2200],
  ['White rum', 'ml', 2500, 600, 2000], ['Lemon', 'pcs', 60, 15, 250 * 1000], ['Mint', 'g', 400, 100, 6000],
  ['Sugar syrup', 'ml', 3000, 600, 300],
];
for (const [name, unit, stock, low, cost] of NEW_INGREDIENTS) {
  const ing = run(db, 'INSERT INTO ingredients (name, unit, stock_qty, low_level, cost_per_1000) VALUES (?, ?, ?, ?, ?)', name, unit, stock, low, cost).id;
  run(db, "INSERT INTO ingredient_moves (ingredient_id, qty_delta, reason, note, created_at) VALUES (?, ?, 'purchase', 'Starting stock', ?)", ing, stock, `${START} 07:00:00`);
}
const ING = new Map(all<{ id: number; name: string }>(db, 'SELECT id, name FROM ingredients').map((i) => [i.name, i.id]));
const PROD = new Map(all<{ id: number; sku: string }>(db, 'SELECT id, sku FROM products').map((p) => [p.sku, p.id]));
const EXTRA_RECIPES: Record<string, [string, number][]> = {
  'CK-01': [['Vodka', 40], ['Blue curacao', 20], ['Lemon', 1], ['Ice', 150], ['Cold cup 400 ml', 1]],
  'CK-02': [['Vodka', 40], ['Coffee liqueur', 30], ['Coffee beans', 18], ['Sugar syrup', 10]],
  'CK-03': [['White rum', 50], ['Lemon', 1], ['Mint', 6], ['Sugar syrup', 20], ['Ice', 150], ['Cold cup 400 ml', 1]],
  'CL-04': [['Lemon', 1], ['Sugar syrup', 30], ['Mint', 3], ['Ice', 150], ['Cold cup 400 ml', 1]],
};
for (const [sku, lines] of Object.entries(EXTRA_RECIPES)) {
  for (const [name, qty] of lines) run(db, 'INSERT INTO recipe_items (product_id, ingredient_id, qty) VALUES (?, ?, ?)', PROD.get(sku)!, ING.get(name)!, qty);
}
run(db, `UPDATE ingredient_moves SET created_at = '${START} 07:00:00'`);
run(db, `UPDATE stock_moves SET created_at = '${START} 07:00:00'`);

// suppliers: what they bring, how much at once, price per kg / L / piece (qepik), how we pay
type Supply = { ing?: string; sku?: string; batch: number; price: number };
const SUPPLIERS: { name: string; phone: string; pay: 'cash' | 'bank' | 'later'; items: Supply[] }[] = [
  { name: 'Kofe Roasters', phone: '+994 50 210 44 10', pay: 'later', items: [{ ing: 'Coffee beans', batch: 5000, price: 3200 }] },
  { name: 'Milk farm', phone: '+994 55 300 12 12', pay: 'cash', items: [{ ing: 'Milk', batch: 30000, price: 250 }, { ing: 'Oat milk', batch: 6000, price: 650 }] },
  { name: 'Sweet Bakery', phone: '+994 70 555 80 80', pay: 'later', items: [
    { sku: 'DS-01', batch: 10, price: 320 }, { sku: 'DS-02', batch: 10, price: 220 }, { sku: 'DS-03', batch: 15, price: 160 },
    { sku: 'DS-04', batch: 8, price: 350 }, { sku: 'DS-05', batch: 20, price: 90 }] },
  { name: 'Pack Baku', phone: '+994 12 444 20 20', pay: 'bank', items: [{ ing: 'Hot cup 250 ml', batch: 1000, price: 15 }, { ing: 'Cold cup 400 ml', batch: 500, price: 20 }] },
  { name: 'Bravo market', phone: '', pay: 'cash', items: [
    { ing: 'Chocolate sauce', batch: 2000, price: 1800 }, { ing: 'Matcha powder', batch: 500, price: 9000 }, { ing: 'Tonic water', batch: 6000, price: 400 },
    { ing: 'Ice', batch: 15000, price: 50 }, { ing: 'Lemon', batch: 60, price: 250 }, { ing: 'Mint', batch: 400, price: 6000 }, { ing: 'Sugar syrup', batch: 3000, price: 300 }] },
  { name: 'Drinks Depo', phone: '+994 50 777 11 22', pay: 'bank', items: [
    { ing: 'Vodka', batch: 3000, price: 1600 }, { ing: 'Coffee liqueur', batch: 2000, price: 2400 }, { ing: 'Blue curacao', batch: 1500, price: 2200 }, { ing: 'White rum', batch: 2500, price: 2000 }] },
];
const supplierIds = new Map<string, number>();
for (const s of SUPPLIERS) supplierIds.set(s.name, suppliers.saveSupplier(db, null, { name: s.name, phone: s.phone, note: '', active: true }));

const RENT = payroll.savePerson(db, null, 'Rent', 150000, 'bill');
const UTIL = payroll.savePerson(db, null, 'Utilities', 30000, 'bill');
const NET = payroll.savePerson(db, null, 'Internet', 4000, 'bill');
const SALARIES: [number, number][] = [
  [payroll.savePerson(db, null, 'Aysel', 90000), 90000],
  [payroll.savePerson(db, null, 'Murad', 90000), 90000],
  [payroll.savePerson(db, null, 'Leyla', 110000), 110000],
];
expenses.addExpenseType(db, 'Cleaning');

// ══ What people order ═══════════════════════════════════════
const MENU: [string, number][] = [
  ['CF-01', 6], ['CF-02', 10], ['CF-03', 12], ['CF-04', 14], ['CF-05', 6], ['CF-06', 5], ['CF-07', 4], ['CF-08', 3],
  ['CL-01', 8], ['CL-02', 5], ['CL-03', 3], ['CL-04', 4], ['CL-05', 3],
  ['DS-01', 5], ['DS-02', 4], ['DS-03', 6], ['DS-04', 3], ['DS-05', 4],
];
const COCKTAILS: [string, number][] = [['CK-01', 3], ['CK-02', 3], ['CK-03', 2]];
const STAFF_ITEMS = ['CF-02', 'CF-04', 'CF-03', 'CF-01', 'DS-03', 'DS-05'];
const TABLES = all<{ id: number; kind: string }>(db, 'SELECT id, kind FROM tables');
const FLOOR = TABLES.filter((t) => t.kind === 'dine_in').map((t) => t.id);
const TAKEAWAY = TABLES.find((t) => t.kind === 'takeaway')!.id;
const STAFF = TABLES.find((t) => t.kind === 'staff')!.id;

/** Adds a product unless a counted item (dessert) has run out. Checked first: inside the day's
 *  transaction a failed add would leave an empty order behind. */
function add(table: number, sku: string, user: number): void {
  const p = one<{ id: number; track_stock: number; stock_qty: number }>(db, 'SELECT id, track_stock, stock_qty FROM products WHERE sku = ?', sku)!;
  if (p.track_stock) {
    const inOrder = one<{ qty: number }>(db, "SELECT coalesce(sum(oi.qty), 0) AS qty FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.table_id = ? AND o.status = 'open' AND oi.product_id = ?", table, p.id)!.qty;
    if (inOrder + 1 > p.stock_qty) return;
  }
  orders.addItem(db, table, p.id, user);
}

function menuFor(date: string, evening: boolean): [string, number][] {
  const month = Number(date.slice(5, 7));
  const iced = month <= 9 ? 1.6 : month === 10 ? 1 : 0.6; // summer → more iced drinks
  const list = MENU.map(([sku, w]): [string, number] => [sku, sku.startsWith('CL') ? w * iced : w]);
  return evening ? [...list, ...COCKTAILS] : list;
}

/** One guest order: items, sometimes a discount / treat / cancel, then payment. */
function guestOrder(date: string, evening: boolean, cashier: number): void {
  const table = chance(0.35) ? TAKEAWAY : pick(FLOOR);
  const n = weighted([[1, 55], [2, 30], [3, 12], [4, 3]]);
  const menu = menuFor(date, evening);
  for (let i = 0; i < n; i++) {
    const sku = weighted(menu);
    add(table, sku, cashier); // a dessert that ran out is simply skipped
  }
  const order = orders.openOrder(db, table);
  if (!order) return;
  if (chance(0.01)) { orders.voidOrder(db, table, cashier); return; }
  if (chance(0.025)) orders.changeTreat(db, order.items[0]!.id, 1);
  if (chance(0.07)) orders.setDiscount(db, table, weighted([[10, 6], [20, 3], [25, 1], [50, 0.3]]), null);
  else if (chance(0.02)) orders.setDiscount(db, table, 0, Math.min(pick([50, 100, 150, 200]), orders.openOrder(db, table)!.subtotal));
  const total = orders.openOrder(db, table)!.total;
  if (total === 0) { orders.pay(db, table, { method: 'card', received: null }, cashier); return; }
  const method = weighted([['card', 55], ['cash', 40], ['split', 5]]);
  if (method === 'cash') {
    const round = pick([100, 500, 1000, 2000]);
    orders.pay(db, table, { method, received: Math.ceil(total / round) * round }, cashier);
  } else if (method === 'split' && total > 200) {
    orders.pay(db, table, { method, received: null, cardPart: Math.round(total / 2) }, cashier);
  } else {
    orders.pay(db, table, { method: 'card', received: null }, cashier);
  }
}

function staffDrink(cashier: number): void {
  const n = weighted([[1, 70], [2, 25], [3, 5]]);
  for (let i = 0; i < n; i++) {
    add(STAFF, pick(STAFF_ITEMS), cashier);
  }
  if (orders.openOrder(db, STAFF)) orders.closeStaff(db, STAFF, cashier);
}

/** Morning: suppliers bring what is low. Some pay at once, some later. */
function deliveries(date: string): void {
  const month = Number(date.slice(5, 7));
  for (const s of SUPPLIERS) {
    const lines: suppliers.DeliveryInput['lines'] = [];
    for (const it of s.items) {
      if (it.ing) {
        const ing = one<{ stock_qty: number; low_level: number; unit: string }>(db, 'SELECT stock_qty, low_level, unit FROM ingredients WHERE id = ?', ING.get(it.ing)!)!;
        if (ing.stock_qty > ing.low_level * 1.5) continue;
        let price = it.price;
        if (it.ing === 'Milk' && month >= 10) price = 280; // milk got dearer in October
        const qty = it.batch;
        const cost = ing.unit === 'pcs' ? qty * price : Math.round((qty * price) / 1000);
        lines.push({ kind: 'ingredient', id: ING.get(it.ing)!, qty, price: cost });
      } else {
        const p = one<{ stock_qty: number }>(db, 'SELECT stock_qty FROM products WHERE id = ?', PROD.get(it.sku!)!)!;
        if (p.stock_qty > 5) continue;
        lines.push({ kind: 'product', id: PROD.get(it.sku!)!, qty: it.batch, price: it.batch * it.price });
      }
    }
    if (lines.length === 0) continue;
    const paidInFull = s.pay !== 'later' || chance(0.2);
    suppliers.receiveDelivery(db, supplierIds.get(s.name)!, {
      lines, other: null, note: '', date, paidNow: null, paidInFull, paidFrom: s.pay === 'bank' || s.pay === 'later' ? 'bank' : 'cash',
    }, ADMIN);
  }
  // pay what we owe the roaster and the bakery every Monday
  if (new Date(`${date}T12:00:00Z`).getUTCDay() === 1) {
    for (const name of ['Kofe Roasters', 'Sweet Bakery']) {
      const owed = suppliers.getSupplier(db, supplierIds.get(name)!).owed;
      if (owed > 0) suppliers.paySupplier(db, supplierIds.get(name)!, owed, name === 'Sweet Bakery' ? 'cash' : 'bank', '', date, ADMIN);
    }
  }
}

/** Rent, utilities, internet, salaries, cleaning, repairs … on their days */
function monthlyCosts(date: string, isToday: boolean): void {
  const day = Number(date.slice(8, 10));
  const month = date.slice(0, 7);
  const thisMonth = businessDate().slice(0, 7) === month;
  if (day === 3) payroll.paySalary(db, NET, 4000, 'bank', date, '', ADMIN);
  if (day === 5) payroll.paySalary(db, RENT, 150000, 'bank', date, '', ADMIN);
  if (day === 22 && !thisMonth) payroll.paySalary(db, UTIL, between(24000, 34000), 'bank', date, '', ADMIN);
  if (day === 28 && !thisMonth) for (const [p, amount] of SALARIES) payroll.paySalary(db, p, amount, 'cash', date, '', ADMIN);
  if (day === 15 && thisMonth) payroll.paySalary(db, SALARIES[2]![0], 50000, 'cash', date, 'Advance', ADMIN); // half salary in advance
  if (day === 1 || day === 16) expenses.addExpense(db, { date, amount: between(2000, 3500), category: 'Cleaning', note: 'Cleaning lady', paidFrom: 'cash' }, ADMIN);
  if (new Date(`${date}T12:00:00Z`).getUTCDay() === 6 && !isToday) {
    expenses.addExpense(db, { date, amount: between(1500, 4500), category: 'supplies', note: pick(['Napkins, sugar', 'Cleaning things', 'Water, cups']), paidFrom: 'cash' }, ADMIN);
  }
  if (date === '2026-09-14') expenses.addExpense(db, { date, amount: 18000, category: 'repairs', note: 'Coffee machine service', paidFrom: 'bank' }, ADMIN);
  if (date === '2026-10-31') expenses.addExpense(db, { date, amount: 4500, category: 'extra', note: 'Halloween decoration', paidFrom: 'cash' }, ADMIN);
  if (date === '2026-11-08') expenses.addExpense(db, { date, amount: 6500, category: 'repairs', note: 'Grinder blades', paidFrom: 'cash' }, ADMIN);
}

/** Spoiled goods now and then; a stock count on the last day of the month */
function wasteAndCounts(date: string): void {
  if (chance(0.3)) {
    const sku = pick(['DS-01', 'DS-03', 'DS-04']);
    const left = one<{ stock_qty: number }>(db, 'SELECT stock_qty FROM products WHERE id = ?', PROD.get(sku)!)!.stock_qty;
    if (left > 0) moveStock(db, PROD.get(sku)!, 'waste', 1, 'Stale');
  }
  if (chance(0.1)) moveIngredient(db, ING.get('Milk')!, 'waste', pick([500, 1000]), 'Went sour');
  if (addDays(date, 1).slice(8, 10) === '01') {
    for (const name of ['Coffee beans', 'Milk', 'Chocolate sauce', 'Vodka', 'Hot cup 250 ml']) {
      const stock = one<{ stock_qty: number }>(db, 'SELECT stock_qty FROM ingredients WHERE id = ?', ING.get(name)!)!.stock_qty;
      const counted = Math.max(0, Math.round(stock * (1 + (rnd() * 0.03 - 0.02))));
      moveIngredient(db, ING.get(name)!, 'count', counted, 'Month-end count');
    }
  }
}

// ══ Times: the POS writes "now" — move everything to the simulated day ══
const TIME_TABLES = ['orders', 'shifts', 'expenses', 'supplier_bills', 'stock_moves', 'ingredient_moves'] as const;
type Marks = Record<(typeof TIME_TABLES)[number], number>;
const marks = (): Marks => Object.fromEntries(TIME_TABLES.map((t) => [t, maxId(t)])) as Marks;
const at = (date: string, minutes: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCMinutes(minutes);
  return d.toISOString().slice(0, 19).replace('T', ' ');
};

function fixTimes(date: string, before: Marks, shiftTimes: [number, number, number | null][]): void {
  // shifts: [id, opened (minutes from midnight), closed]
  for (const [sid, open, close] of shiftTimes) {
    run(db, 'UPDATE shifts SET opened_at = ?, closed_at = ? WHERE id = ?', at(date, open), close === null ? null : at(date, close), sid);
  }
  // orders of each shift: spread over the shift, in order
  const dayOrders = all<{ id: number; shift_id: number }>(db, 'SELECT id, shift_id FROM orders WHERE id > ? ORDER BY id', before.orders);
  for (const [sid, open, close] of shiftTimes) {
    const list = dayOrders.filter((o) => o.shift_id === sid);
    const end = close ?? open + 60 * 3;
    list.forEach((o, i) => {
      const paid = Math.round(open + 10 + ((end - open - 20) * (i + rnd() * 0.8)) / Math.max(1, list.length));
      run(db, 'UPDATE orders SET business_date = ?, created_at = ?, paid_at = CASE WHEN paid_at IS NULL THEN NULL ELSE ? END WHERE id = ?',
        date, at(date, paid - between(3, 25)), at(date, paid), o.id);
    });
  }
  run(db, `UPDATE orders SET day_no = (SELECT count(*) FROM orders o2 WHERE o2.business_date = orders.business_date AND o2.id <= orders.id) WHERE id > ?`, before.orders);
  for (const t of ['stock_moves', 'ingredient_moves'] as const) {
    run(db, `UPDATE ${t} SET created_at = coalesce((SELECT coalesce(o.paid_at, o.created_at) FROM orders o WHERE o.id = ${t}.order_id), ?) WHERE id > ?`, at(date, 9 * 60), before[t]);
  }
  run(db, "UPDATE expenses SET date = CASE WHEN paid_from = 'drawer' THEN ? ELSE date END, created_at = date || ' 13:00:00' WHERE id > ?", date, before.expenses);
  run(db, "UPDATE expenses SET created_at = date || ' 13:00:00' WHERE id > ?", before.expenses);
  run(db, 'UPDATE supplier_bills SET created_at = ? WHERE id > ?', at(date, 9 * 60), before.supplier_bills);
}

// ══ Every day from 1 August to today ════════════════════════
const today = businessDate();
const nowMinutes = (() => { const d = new Date(Date.now() + 4 * 3600_000); return d.getUTCHours() * 60 + d.getUTCMinutes(); })(); // Baku time
const started = Date.now();
let days = 0;

for (let date = START; date <= today; date = addDays(date, 1)) {
  const isToday = date === today;
  if (isToday && nowMinutes < 9 * 60) break; // too early: nothing happened today yet
  tx(db, () => {
    const before = marks();
    const week = Math.floor((Date.parse(date) - Date.parse(START)) / (7 * 86400_000));
    const [morning, evening] = week % 2 === 0 ? [AYSEL, MURAD] : [MURAD, AYSEL];
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const weekend = weekday === 0 || weekday === 6 || weekday === 5;
    const growth = 0.9 + (Date.parse(date) - Date.parse(START)) / (110 * 86400_000) * 0.25;
    const total = Math.round(between(60, 95) * (weekend ? 1.3 : 1) * growth);

    deliveries(date);
    monthlyCosts(date, isToday);

    const first = shifts.openShift(db, morning, 5000);
    if (isToday) {
      // today: only the morning so far, scaled to the time now; two tables still open
      const share = Math.min(1, (nowMinutes - 8 * 60) / (15.5 * 60 - 8 * 60));
      for (let i = 0; i < Math.round(total * 0.45 * share); i++) guestOrder(date, false, morning);
      staffDrink(morning);
      orders.addItem(db, FLOOR[2]!, PROD.get('CF-04')!, morning);
      orders.addItem(db, FLOOR[2]!, PROD.get('DS-01')!, morning);
      orders.addItem(db, FLOOR[5]!, PROD.get('CF-03')!, morning);
      fixTimes(date, before, [[first.id, 8 * 60, null]]);
      run(db, 'UPDATE orders SET paid_at = CASE WHEN paid_at IS NULL THEN NULL ELSE min(paid_at, ?) END, created_at = min(created_at, ?) WHERE id > ?',
        at(date, nowMinutes - 5), at(date, nowMinutes - 10), before.orders);
      return;
    }

    for (let i = 0; i < Math.round(total * 0.45); i++) guestOrder(date, false, morning);
    staffDrink(morning);
    if (chance(0.5)) staffDrink(morning);
    if (chance(0.15)) expenses.cashOut(db, morning, between(800, 2500), 'supplies', pick(['Milk 5 L', 'Lemons', 'Ice', 'Sugar']));
    const diff1 = chance(0.75) ? 0 : between(-500, 200);
    const { opened: second } = shifts.handOver(db, morning, evening, shifts.shiftSummary(db, first.id).expectedCash + diff1, diff1 ? 'Counted at hand over' : '');

    for (let i = 0; i < Math.round(total * 0.55); i++) guestOrder(date, true, chance(0.1) ? LEYLA : evening);
    staffDrink(evening);
    if (chance(0.4)) staffDrink(LEYLA);
    if (chance(0.1)) expenses.cashOut(db, evening, between(500, 2000), 'supplies', pick(['Milk', 'Napkins', 'Ice']));
    wasteAndCounts(date);
    const diff2 = chance(0.7) ? 0 : between(-800, 300);
    shifts.closeShift(db, evening, shifts.shiftSummary(db, second.id).expectedCash + diff2, diff2 < 0 ? 'Short' : '');

    fixTimes(date, before, [[first.id, 8 * 60, 15 * 60 + 30], [second.id, 15 * 60 + 30, 23 * 60 + 40]]);
  });
  days++;
}
run(db, 'DELETE FROM print_jobs');
db.exec('PRAGMA wal_checkpoint(TRUNCATE)');

const sum = one<{ n: number; revenue: number }>(db, "SELECT count(*) AS n, coalesce(sum(total), 0) AS revenue FROM orders WHERE status = 'paid'")!;
console.log(`Demo: ${days} days, ${sum.n} paid orders, ${(sum.revenue / 100).toFixed(2)} ₼ sales → data/demo.db (${((Date.now() - started) / 1000).toFixed(1)} s)`);
console.log('Open it with: npm run dev:demo');
