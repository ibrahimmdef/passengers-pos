// ─────────────────────────────────────────────────────────────
// SİFARİŞ QAYDALARI — kassanın "beyni".
//
// Əsas qaydalar:
//   • Hər masada eyni anda ən çox BİR açıq sifariş olur.
//   • Masaya ilk məhsul əlavə olunanda sifariş avtomatik açılır.
//   • Son məhsul silinəndə boş sifariş silinir, masa yenə "Free" olur.
//   • Ödəniş (Pay) → status 'paid', satışa yazılır, stok azalır.
//   • Staff masası → status 'staff', ödəniş YOXDUR, satışa yazılmır, yalnız stok azalır.
//   • Hər yazma bir tranzaksiyadadır: ya tam yazılır, ya heç yazılmır.
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { businessDate } from './money.ts';
import type { Table, TableOverview, OrderWithItems, Order, OrderItem, Product, PaymentMethod, Qepik } from './types.ts';

/** Kassirə göstəriləcək səhv (məs. "stokda qalmayıb"). Ekranda qırmızı bildiriş kimi çıxır. */
export class UserError extends Error {}

// ══ Oxuma ═══════════════════════════════════════════════════

export function getTable(db: Db, tableId: number): Table {
  const table = one<Table>(db, 'SELECT * FROM tables WHERE id = ? AND active = 1', tableId);
  if (!table) throw new UserError('Table not found.');
  return table;
}

/** Masalar ekranı: hər masa + açıq sifarişinin cəmi, məhsul sayı, açılma vaxtı. */
export function tablesOverview(db: Db): TableOverview[] {
  return all<TableOverview>(db, `
    SELECT t.*, o.id AS order_id, o.day_no, o.total, o.created_at,
      (SELECT coalesce(sum(qty), 0) FROM order_items WHERE order_id = o.id) AS item_count
    FROM tables t
    LEFT JOIN orders o ON o.table_id = t.id AND o.status = 'open'
    WHERE t.active = 1
    ORDER BY t.sort, t.id`);
}

export function getOrder(db: Db, orderId: number): OrderWithItems | null {
  const order = one<Order>(db, 'SELECT * FROM orders WHERE id = ?', orderId);
  if (!order) return null;
  const items = all<OrderItem>(db, `
    SELECT *, unit_price * qty AS line_total
    FROM order_items WHERE order_id = ? ORDER BY id`, orderId);
  return { ...order, items };
}

/** Masanın açıq sifarişi (yoxdursa null). */
export function openOrder(db: Db, tableId: number): OrderWithItems | null {
  const row = one<{ id: number }>(db, "SELECT id FROM orders WHERE table_id = ? AND status = 'open'", tableId);
  return row ? getOrder(db, row.id) : null;
}

// ══ Məhsul əlavə etmək / silmək ══════════════════════════════

export function addItem(db: Db, tableId: number, productId: number): void {
  tx(db, () => {
    getTable(db, tableId);
    const product = one<Product>(db, 'SELECT * FROM products WHERE id = ? AND active = 1', productId);
    if (!product) throw new UserError('Product not found or not on sale.');

    const orderId = openOrder(db, tableId)?.id ?? createOrder(db, tableId);

    if (product.track_stock) {
      const inOrder = one<{ qty: number }>(db,
        'SELECT qty FROM order_items WHERE order_id = ? AND product_id = ?', orderId, product.id)?.qty ?? 0;
      if (inOrder + 1 > product.stock_qty) {
        throw new UserError(`${product.name}: only ${product.stock_qty} left in stock.`);
      }
    }

    // eyni məhsul artıq varsa miqdarı +1, yoxdursa yeni sətir
    run(db, `
      INSERT INTO order_items (order_id, product_id, name, unit_price, qty) VALUES (?, ?, ?, ?, 1)
      ON CONFLICT (order_id, product_id) DO UPDATE SET qty = qty + 1`,
      orderId, product.id, product.name, product.price);
    recalculateTotals(db, orderId);
  });
}

/** Sətrin miqdarını +1 / −1 edir. Masanın id-sini qaytarır. */
export function changeQty(db: Db, itemId: number, delta: 1 | -1): number {
  return tx(db, () => {
    const item = one<OrderItem & { table_id: number; track_stock: number; stock_qty: number }>(db, `
      SELECT oi.*, o.table_id, p.track_stock, p.stock_qty
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id AND o.status = 'open'
      JOIN products p ON p.id = oi.product_id
      WHERE oi.id = ?`, itemId);
    if (!item) throw new UserError('Line not found. Refresh the screen.');

    const newQty = item.qty + delta;
    if (delta > 0 && item.track_stock && newQty > item.stock_qty) {
      throw new UserError(`${item.name}: only ${item.stock_qty} left in stock.`);
    }

    if (newQty <= 0) run(db, 'DELETE FROM order_items WHERE id = ?', itemId);
    else run(db, 'UPDATE order_items SET qty = ? WHERE id = ?', newQty, itemId);

    recalculateTotals(db, item.order_id);
    deleteIfEmpty(db, item.order_id);
    return item.table_id;
  });
}

// ══ Sifarişi bağlamaq ════════════════════════════════════════

/** Ödəniş. Nağdda qalığı (qəpik) qaytarır. */
export function pay(db: Db, tableId: number, input: { method: string; received: Qepik | null }) {
  return tx(db, () => {
    const table = getTable(db, tableId);
    if (table.kind === 'staff') throw new UserError('Staff orders are not paid. Use "Record staff use".');

    const order = openOrder(db, tableId);
    if (!order || order.items.length === 0) throw new UserError('Nothing to pay: the order is empty.');
    if (!isPaymentMethod(input.method)) throw new UserError('Choose a payment method.');

    let received: Qepik | null = null;
    let change: Qepik = 0;
    if (input.method === 'cash') {
      received = input.received ?? order.total; // heç nə yazılmayıbsa — dəqiq məbləğ
      if (received < order.total) throw new UserError('Cash received is less than the total.');
      change = received - order.total;
    }

    run(db, `
      UPDATE orders SET status = 'paid', paid_at = datetime('now','localtime'),
        payment_method = ?, cash_received = ?, change_given = ?
      WHERE id = ?`,
      input.method, received, input.method === 'cash' ? change : null, order.id);
    takeFromStock(db, order.id, 'sale');

    return { orderId: order.id, dayNo: order.day_no, total: order.total, change, method: input.method };
  });
}

/** Staff masası: ödənişsiz bağlanır, satışa yazılmır, yalnız stok azalır. */
export function closeStaff(db: Db, tableId: number) {
  return tx(db, () => {
    const table = getTable(db, tableId);
    if (table.kind !== 'staff') throw new UserError('Only the Staff table can record staff use.');

    const order = openOrder(db, tableId);
    if (!order || order.items.length === 0) throw new UserError('Nothing to record: the order is empty.');

    run(db, "UPDATE orders SET status = 'staff', paid_at = datetime('now','localtime') WHERE id = ?", order.id);
    takeFromStock(db, order.id, 'staff');

    return { orderId: order.id, dayNo: order.day_no };
  });
}

/** Ləğv: sifariş silinmir, "void" kimi qalır ki, hesabatda görünsün. Stok dəyişmir. */
export function voidOrder(db: Db, tableId: number): void {
  tx(db, () => {
    const order = openOrder(db, tableId);
    if (order) run(db, "UPDATE orders SET status = 'void' WHERE id = ?", order.id);
  });
}

// ══ Daxili köməkçilər ════════════════════════════════════════

function createOrder(db: Db, tableId: number): number {
  const date = businessDate();
  const next = one<{ n: number }>(db,
    'SELECT coalesce(max(day_no), 0) + 1 AS n FROM orders WHERE business_date = ?', date)!.n;
  return run(db, 'INSERT INTO orders (table_id, business_date, day_no) VALUES (?, ?, ?)', tableId, date, next).id;
}

function recalculateTotals(db: Db, orderId: number): void {
  run(db, `
    UPDATE orders SET
      subtotal = (SELECT coalesce(sum(unit_price * qty), 0) FROM order_items WHERE order_id = orders.id),
      total = max(0, (SELECT coalesce(sum(unit_price * qty), 0) FROM order_items WHERE order_id = orders.id) - discount)
    WHERE id = ?`, orderId);
}

function deleteIfEmpty(db: Db, orderId: number): void {
  const count = one<{ n: number }>(db, 'SELECT count(*) AS n FROM order_items WHERE order_id = ?', orderId)!.n;
  if (count === 0) run(db, "DELETE FROM orders WHERE id = ? AND status = 'open'", orderId);
}

/** Sayılan məhsulları (desertlər) stokdan çıxır və hərəkəti qeyd edir. */
function takeFromStock(db: Db, orderId: number, reason: 'sale' | 'staff'): void {
  const tracked = all<{ product_id: number; qty: number }>(db, `
    SELECT oi.product_id, oi.qty FROM order_items oi
    JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = ? AND p.track_stock = 1`, orderId);

  for (const { product_id, qty } of tracked) {
    run(db, 'UPDATE products SET stock_qty = stock_qty - ? WHERE id = ?', qty, product_id);
    run(db, 'INSERT INTO stock_moves (product_id, qty_delta, reason, order_id) VALUES (?, ?, ?, ?)',
      product_id, -qty, reason, orderId);
  }
}

function isPaymentMethod(value: string): value is PaymentMethod {
  return value === 'cash' || value === 'card';
}
