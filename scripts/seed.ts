// ─────────────────────────────────────────────────────────────
// SAMPLE DATA   npm run seed
//
//   1. Menu, tables, users      — only if there are no products yet
//   2. Ingredients and recipes  — only if there are no ingredients yet
//      (recipes are matched to products by their code, e.g. CF-04 = Latte)
//
// It never overwrites or changes existing data, so it is safe to run again.
// Prices are in qepik: 300 = 3.00 ₼. Ingredient amounts are in g / ml / pcs.
// ─────────────────────────────────────────────────────────────
import { openDb, tx, one, run } from '../src/database/db.ts';
import { costFromInput, type Unit } from '../src/logic/units.ts';

const MENU: Record<string, [name: string, sku: string, price: number][]> = {
  Coffee: [
    ['Espresso', 'CF-01', 300], ['Americano', 'CF-02', 400], ['Cappuccino', 'CF-03', 550],
    ['Latte', 'CF-04', 580], ['Flat White', 'CF-05', 600], ['Raf', 'CF-06', 650],
    ['Mocha', 'CF-07', 650], ['Filter coffee', 'CF-08', 500],
  ],
  Cold: [
    ['Ice Latte', 'CL-01', 650], ['Ice Americano', 'CL-02', 500], ['Espresso Tonic', 'CL-03', 700],
    ['Lemonade', 'CL-04', 600], ['Matcha Ice', 'CL-05', 750],
  ],
  Cocktails: [
    ['Cosmic Blue', 'CK-01', 1200], ['Espresso Martini', 'CK-02', 1400], ['Mojito', 'CK-03', 1100],
  ],
  Desserts: [
    ['San Sebastian', 'DS-01', 800], ['Brownie', 'DS-02', 600], ['Croissant', 'DS-03', 450],
    ['Tiramisu', 'DS-04', 850], ['Cookie', 'DS-05', 300],
  ],
};
const FLOOR_TABLES = 10;
const DESSERT_START_STOCK = 12; // desserts are counted by the piece

// name, unit, starting stock, "low" level, purchase cost in qepik per kg / L / piece
const INGREDIENTS: [name: string, unit: Unit, stock: number, low: number, cost: number][] = [
  ['Coffee beans', 'g', 5000, 1000, 3200],
  ['Milk', 'ml', 20000, 4000, 250],
  ['Oat milk', 'ml', 4000, 1000, 650],
  ['Chocolate sauce', 'ml', 2000, 300, 1800],
  ['Matcha powder', 'g', 500, 100, 9000],
  ['Tonic water', 'ml', 6000, 1000, 400],
  ['Ice', 'g', 10000, 2000, 50],
  ['Hot cup 250 ml', 'pcs', 500, 100, 15],
  ['Cold cup 400 ml', 'pcs', 300, 60, 20],
];

// purchase cost of one dessert, qepik
const DESSERT_COSTS: Record<string, number> = { 'DS-01': 320, 'DS-02': 220, 'DS-03': 160, 'DS-04': 350, 'DS-05': 90 };

// product code → [ingredient, amount per portion]
const RECIPES: Record<string, [ingredient: string, qty: number][]> = {
  'CF-01': [['Coffee beans', 18], ['Hot cup 250 ml', 1]],
  'CF-02': [['Coffee beans', 18], ['Hot cup 250 ml', 1]],
  'CF-03': [['Coffee beans', 18], ['Milk', 150], ['Hot cup 250 ml', 1]],
  'CF-04': [['Coffee beans', 18], ['Milk', 220], ['Hot cup 250 ml', 1]],
  'CF-05': [['Coffee beans', 18], ['Milk', 130], ['Hot cup 250 ml', 1]],
  'CF-06': [['Coffee beans', 18], ['Milk', 180], ['Hot cup 250 ml', 1]],
  'CF-07': [['Coffee beans', 18], ['Milk', 180], ['Chocolate sauce', 30], ['Hot cup 250 ml', 1]],
  'CF-08': [['Coffee beans', 15], ['Hot cup 250 ml', 1]],
  'CL-01': [['Coffee beans', 18], ['Milk', 200], ['Ice', 150], ['Cold cup 400 ml', 1]],
  'CL-02': [['Coffee beans', 18], ['Ice', 150], ['Cold cup 400 ml', 1]],
  'CL-03': [['Coffee beans', 18], ['Tonic water', 150], ['Ice', 150], ['Cold cup 400 ml', 1]],
  'CL-05': [['Matcha powder', 4], ['Milk', 200], ['Ice', 150], ['Cold cup 400 ml', 1]],
};

const db = openDb();
const count = (table: string) => one<{ n: number }>(db, `SELECT count(*) AS n FROM ${table}`)!.n;

// ── 1. menu, tables, users ──
if (count('products') > 0) {
  console.log('Menu: already there, skipped.');
} else {
  tx(db, () => {
    Object.entries(MENU).forEach(([category, items], categoryOrder) => {
      const categoryId = run(db, 'INSERT INTO categories (name, sort) VALUES (?, ?)', category, categoryOrder).id;
      items.forEach(([name, sku, price], productOrder) => {
        const tracked = category === 'Desserts' ? 1 : 0;
        const productId = run(db,
          'INSERT INTO products (category_id, name, sku, price, track_stock, stock_qty, unit_cost, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          categoryId, name, sku, price, tracked, tracked ? DESSERT_START_STOCK : 0, DESSERT_COSTS[sku] ?? 0, productOrder).id;
        // stock is the sum of its moves: the starting stock is a move too
        if (tracked) run(db, "INSERT INTO stock_moves (product_id, qty_delta, reason, note, cost) VALUES (?, ?, 'adjust', 'Starting stock', 0)", productId, DESSERT_START_STOCK);
      });
    });
    run(db, "INSERT INTO users (name, role) VALUES ('Admin', 'admin'), ('Cashier', 'cashier')");
    for (let i = 1; i <= FLOOR_TABLES; i++) {
      run(db, "INSERT INTO tables (name, kind, sort, area_id) VALUES (?, 'dine_in', ?, (SELECT min(id) FROM table_areas))", `Table ${i}`, i);
    }
    run(db, "INSERT INTO tables (name, kind, sort) VALUES ('Takeaway', 'takeaway', 100), ('Staff', 'staff', 101)");
  });
  console.log('Menu: sample menu, tables and users created.');
}

// ── 2. ingredients and recipes ──
if (count('ingredients') > 0) {
  console.log('Ingredients: already there, skipped.');
} else {
  let recipes = 0;
  tx(db, () => {
    const ids = new Map<string, number>();
    for (const [name, unit, stock, low, cost] of INGREDIENTS) {
      const id = run(db, 'INSERT INTO ingredients (name, unit, stock_qty, low_level, cost_per_1000) VALUES (?, ?, ?, ?, ?)',
        name, unit, stock, low, costFromInput(cost, unit)).id;
      run(db, "INSERT INTO ingredient_moves (ingredient_id, qty_delta, reason, note) VALUES (?, ?, 'purchase', 'Starting stock')", id, stock);
      ids.set(name, id);
    }
    for (const [sku, lines] of Object.entries(RECIPES)) {
      const product = one<{ id: number }>(db, 'SELECT id FROM products WHERE sku = ?', sku);
      if (!product) continue; // product was renamed or removed — skip its recipe
      for (const [ingredient, qty] of lines) {
        run(db, 'INSERT INTO recipe_items (product_id, ingredient_id, qty) VALUES (?, ?, ?)', product.id, ids.get(ingredient)!, qty);
      }
      recipes++;
    }
  });
  console.log(`Ingredients: ${INGREDIENTS.length} ingredients and ${recipes} recipes created.`);
}
