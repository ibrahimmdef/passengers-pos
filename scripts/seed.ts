// ─────────────────────────────────────────────────────────────
// SAMPLE DATA: menu, tables, users.   npm run seed
// Only writes into an empty database — never overwrites existing data.
// Prices are in qepik: 300 = 3.00 ₼
// ─────────────────────────────────────────────────────────────
import { openDb, tx, one, run } from '../src/database/db.ts';

const MENU: Record<string, [name: string, sku: string, price: number][]> = {
  Coffee: [
    ['Espresso', 'KF-01', 300], ['Americano', 'KF-02', 400], ['Cappuccino', 'KF-03', 550],
    ['Latte', 'KF-04', 580], ['Flat White', 'KF-05', 600], ['Raf', 'KF-06', 650],
    ['Mocha', 'KF-07', 650], ['Filter coffee', 'KF-08', 500],
  ],
  Cold: [
    ['Ice Latte', 'SY-01', 650], ['Ice Americano', 'SY-02', 500], ['Espresso Tonic', 'SY-03', 700],
    ['Lemonade', 'SY-04', 600], ['Matcha Ice', 'SY-05', 750],
  ],
  Cocktails: [
    ['Cosmic Blue', 'KT-01', 1200], ['Espresso Martini', 'KT-02', 1400], ['Mojito', 'KT-03', 1100],
  ],
  Desserts: [
    ['San Sebastian', 'DS-01', 800], ['Brownie', 'DS-02', 600], ['Croissant', 'DS-03', 450],
    ['Tiramisu', 'DS-04', 850], ['Cookie', 'DS-05', 300],
  ],
};

const FLOOR_TABLES = 10;
const DESSERT_START_STOCK = 12; // desserts are counted by the piece

const db = openDb();

if (one<{ n: number }>(db, 'SELECT count(*) AS n FROM products')!.n > 0) {
  console.log('Database already has products, seed skipped.');
  process.exit(0);
}

tx(db, () => {
  Object.entries(MENU).forEach(([category, items], categoryOrder) => {
    const categoryId = run(db, 'INSERT INTO categories (name, sort) VALUES (?, ?)', category, categoryOrder).id;
    items.forEach(([name, sku, price], productOrder) => {
      const tracked = category === 'Desserts' ? 1 : 0;
      run(db,
        'INSERT INTO products (category_id, name, sku, price, track_stock, stock_qty, sort) VALUES (?, ?, ?, ?, ?, ?, ?)',
        categoryId, name, sku, price, tracked, tracked ? DESSERT_START_STOCK : 0, productOrder);
    });
  });

  run(db, "INSERT INTO users (name, role) VALUES ('Admin', 'admin'), ('Cashier', 'cashier')");

  for (let i = 1; i <= FLOOR_TABLES; i++) {
    run(db, 'INSERT INTO tables (name, kind, sort) VALUES (?, ?, ?)', `Table ${i}`, 'dine_in', i);
  }
  run(db, "INSERT INTO tables (name, kind, sort) VALUES ('Takeaway', 'takeaway', 100), ('Staff', 'staff', 101)");
});

console.log('Sample menu, tables and users created.');
