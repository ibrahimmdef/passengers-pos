// ─────────────────────────────────────────────────────────────
// ORDER RULES — the "brain" of the POS.
//
// Key rules:
//   • A table has at most ONE open order at a time.
//   • Adding the first product to a table opens an order automatically.
//   • Removing the last product deletes the empty order; the table is "Free" again.
//   • Pay → status 'paid', counts as a sale, reduces stock (pieces + recipe ingredients).
//   • Staff table → status 'staff', NO payment, not a sale, only reduces stock.
//   • Selling needs an open shift; each order records its shift, who opened and who closed it.
//   • Every write is one transaction: all or nothing.
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { businessDate } from './money.ts';
import { UserError } from './errors.ts';
import { useIngredientsForOrder } from './ingredients.ts';
import { freezeOrderCosts } from './costs.ts';
import { currentShift } from './shifts.ts';
import type { Table, TableOverview, OrderWithItems, Order, OrderItem, Product, PaymentMethod, Qepik } from './types.ts';


export { UserError }; // routes and tests use it as orders.UserError

// ══ Reading ═════════════════════════════════════════════════

export function getTable(db: Db, tableId: number): Table {
  const table = one<Table>(db, 'SELECT * FROM tables WHERE id = ? AND active = 1', tableId);
  if (!table) throw new UserError('Table not found.');
  return table;
}

/** Tables screen: each table + its open order’s total, item count and opening time. */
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

/** The open order on a table (null if none). */
export function openOrder(db: Db, tableId: number): OrderWithItems | null {
  const row = one<{ id: number }>(db, "SELECT id FROM orders WHERE table_id = ? AND status = 'open'", tableId);
  return row ? getOrder(db, row.id) : null;
}

// ══ Adding / removing products ══════════════════════════════

export function addItem(db: Db, tableId: number, productId: number, userId: number | null = null): void {
  tx(db, () => {
    getTable(db, tableId);
    const product = one<Product>(db, 'SELECT * FROM products WHERE id = ? AND active = 1', productId);
    if (!product) throw new UserError('Product not found or not on sale.');

    const orderId = openOrder(db, tableId)?.id ?? createOrder(db, tableId, userId);

    if (product.track_stock) {
      const inOrder = one<{ qty: number }>(db,
        'SELECT qty FROM order_items WHERE order_id = ? AND product_id = ?', orderId, product.id)?.qty ?? 0;
      if (inOrder + 1 > product.stock_qty) {
        throw new UserError(`${product.name}: only ${product.stock_qty} left in stock.`);
      }
    }

    // same product already on the order → qty +1, otherwise a new line
    run(db, `
      INSERT INTO order_items (order_id, product_id, name, unit_price, qty) VALUES (?, ?, ?, ?, 1)
      ON CONFLICT (order_id, product_id) DO UPDATE SET qty = qty + 1`,
      orderId, product.id, product.name, product.price);
    recalculateTotals(db, orderId);
  });
}

/** Changes a line’s quantity by +1 / −1. Returns the table id. */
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

// ══ Closing an order ═════════════════════════════════════════

/** Payment. Returns the change (qepik) for cash. */
export function pay(db: Db, tableId: number, input: { method: string; received: Qepik | null }, userId: number | null = null) {
  return tx(db, () => {
    const table = getTable(db, tableId);
    if (table.kind === 'staff') throw new UserError('Staff orders are not paid. Use "Record staff use".');

    const order = openOrder(db, tableId);
    if (!order || order.items.length === 0) throw new UserError('Nothing to pay: the order is empty.');
    if (!isPaymentMethod(input.method)) throw new UserError('Choose a payment method.');

    let received: Qepik | null = null;
    let change: Qepik = 0;
    if (input.method === 'cash') {
      received = input.received ?? order.total; // nothing typed → exact amount
      if (received < order.total) throw new UserError('Cash received is less than the total.');
      change = received - order.total;
    }

    run(db, `
      UPDATE orders SET status = 'paid', paid_at = datetime('now','localtime'),
        payment_method = ?, cash_received = ?, change_given = ?, closed_by = ?
      WHERE id = ?`,
      input.method, received, input.method === 'cash' ? change : null, userId, order.id);
    takeFromStock(db, order.id, 'sale');

    return { orderId: order.id, dayNo: order.day_no, total: order.total, change, method: input.method };
  });
}

/** Staff table: closed without payment, not a sale, only reduces stock. */
export function closeStaff(db: Db, tableId: number, userId: number | null = null) {
  return tx(db, () => {
    const table = getTable(db, tableId);
    if (table.kind !== 'staff') throw new UserError('Only the Staff table can record staff use.');

    const order = openOrder(db, tableId);
    if (!order || order.items.length === 0) throw new UserError('Nothing to record: the order is empty.');

    run(db, "UPDATE orders SET status = 'staff', paid_at = datetime('now','localtime'), closed_by = ? WHERE id = ?", userId, order.id);
    takeFromStock(db, order.id, 'staff');

    return { orderId: order.id, dayNo: order.day_no };
  });
}

/** Cancel: the order is kept as "void" so it shows in reports. Stock is unchanged. */
export function voidOrder(db: Db, tableId: number, userId: number | null = null): void {
  tx(db, () => {
    const order = openOrder(db, tableId);
    if (order) run(db, "UPDATE orders SET status = 'void', closed_by = ? WHERE id = ?", userId, order.id);
  });
}

// ══ Internal helpers ═════════════════════════════════════════

function createOrder(db: Db, tableId: number, userId: number | null): number {
  const shift = currentShift(db);
  if (!shift) throw new UserError('Open a shift before selling.');
  const date = businessDate();
  const next = one<{ n: number }>(db,
    'SELECT coalesce(max(day_no), 0) + 1 AS n FROM orders WHERE business_date = ?', date)!.n;
  return run(db, 'INSERT INTO orders (table_id, business_date, day_no, shift_id, user_id) VALUES (?, ?, ?, ?, ?)',
    tableId, date, next, shift.id, userId).id;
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

/**
 * Takes everything the order used out of stock and records the moves:
 *   • counted products (desserts) by the piece
 *   • ingredients by recipe (beans, milk, cups ...)
 * and freezes each line's cost on the order (for profit reports).
 */
function takeFromStock(db: Db, orderId: number, reason: 'sale' | 'staff'): void {
  freezeOrderCosts(db, orderId);

  const tracked = all<{ product_id: number; qty: number }>(db, `
    SELECT oi.product_id, oi.qty FROM order_items oi
    JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = ? AND p.track_stock = 1`, orderId);

  for (const { product_id, qty } of tracked) {
    run(db, 'UPDATE products SET stock_qty = stock_qty - ? WHERE id = ?', qty, product_id);
    run(db, 'INSERT INTO stock_moves (product_id, qty_delta, reason, order_id) VALUES (?, ?, ?, ?)',
      product_id, -qty, reason, orderId);
  }
  useIngredientsForOrder(db, orderId, reason);
}

function isPaymentMethod(value: string): value is PaymentMethod {
  return value === 'cash' || value === 'card';
}
