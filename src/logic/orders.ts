// ─────────────────────────────────────────────────────────────
// ORDER RULES — the "brain" of the POS.
//
// Key rules:
//   • A table has at most ONE open order at a time.
//   • Adding the first product to a table opens an order automatically.
//   • Removing the last product deletes the empty order; the table is "Free" again.
//   • Pay → status 'paid', counts as a sale, reduces stock (pieces + recipe ingredients).
//   • Staff table → status 'staff', NO payment, not a sale, only reduces stock.
//   • Bar tickets: "Send to bar" prints only new items; paying sends what is left;
//     reducing a sent item or cancelling prints a CANCEL ticket. Paying prints the receipt.
//     (Each print can be turned off in ERP → Settings.)
//   • Selling needs an open shift; each order records its shift, who opened and who closed it.
//   • Lemonade: the guest chooses the syrups (choices.ts); each combination is its own line.
//   • Every write is one transaction: all or nothing.
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { businessDate } from './money.ts';
import { UserError } from './errors.ts';
import { useIngredientsForOrder } from './ingredients.ts';
import { freezeOrderCosts } from './costs.ts';
import { resolveChoice } from './choices.ts';
import { currentShift, getShift, shiftSummary } from './shifts.ts';
import { getSettings } from './settings.ts';
import { enqueue } from './printing.ts';
import { barTicket, receiptTicket, type BarLine } from './tickets.ts';
import { orderNo as formatOrderNo } from './money.ts';
import type { Table, TableOverview, OrderWithItems, Order, OrderItem, Product, Qepik } from './types.ts';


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
    SELECT t.*, a.name AS area_name, o.id AS order_id, o.day_no, o.total, o.created_at, u.name AS owner,
      (SELECT coalesce(sum(qty), 0) FROM order_items WHERE order_id = o.id) AS item_count
    FROM tables t
    LEFT JOIN table_areas a ON a.id = t.area_id
    LEFT JOIN orders o ON o.table_id = t.id AND o.status = 'open'
    LEFT JOIN users u ON u.id = o.user_id
    WHERE t.active = 1
    ORDER BY coalesce(a.sort, 0), a.id, t.sort, t.id`);
}

export function getOrder(db: Db, orderId: number): OrderWithItems | null {
  const order = one<Order>(db, 'SELECT * FROM orders WHERE id = ?', orderId);
  if (!order) return null;
  const items = all<OrderItem>(db, `
    SELECT *, unit_price * (qty - treat_qty) AS line_total
    FROM order_items WHERE order_id = ? ORDER BY id`, orderId);
  return { ...order, items };
}

/** The open order on a table (null if none). */
export function openOrder(db: Db, tableId: number): OrderWithItems | null {
  const row = one<{ id: number }>(db, "SELECT id FROM orders WHERE table_id = ? AND status = 'open'", tableId);
  return row ? getOrder(db, row.id) : null;
}

// ══ Adding / removing products ══════════════════════════════

/** `chosen` = ingredient ids the guest chose (only for products that ask, e.g. Lemonade) */
export function addItem(db: Db, tableId: number, productId: number, userId: number | null = null, chosen: number[] = []): void {
  tx(db, () => {
    getTable(db, tableId);
    const product = one<Product>(db, 'SELECT * FROM products WHERE id = ? AND active = 1', productId);
    if (!product) throw new UserError('Product not found or not on sale.');
    const choice = resolveChoice(db, product, chosen);

    const orderId = openOrder(db, tableId)?.id ?? createOrder(db, tableId, userId);

    if (product.track_stock) {
      const inOrder = one<{ qty: number }>(db,
        'SELECT coalesce(sum(qty), 0) AS qty FROM order_items WHERE order_id = ? AND product_id = ?', orderId, product.id)!.qty;
      if (inOrder + 1 > product.stock_qty) {
        throw new UserError(`${product.name}: only ${product.stock_qty} left in stock.`);
      }
    }

    // same product (with the same choice) already on the order → qty +1, otherwise a new line
    const line = one<{ id: number }>(db, `
      INSERT INTO order_items (order_id, product_id, name, unit_price, qty, choice) VALUES (?, ?, ?, ?, 1, ?)
      ON CONFLICT (order_id, product_id, choice) DO UPDATE SET qty = qty + 1 RETURNING id`,
      orderId, product.id, product.name, product.price, choice.text)!;
    for (const u of choice.uses) {
      run(db, 'INSERT INTO order_item_choices (item_id, ingredient_id, qty) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', line.id, u.id, u.qty);
    }
    recalculateTotals(db, orderId);
  });
}

/** Changes a line’s quantity by +1 / −1. Returns the table id. */
export function changeQty(db: Db, itemId: number, delta: 1 | -1, userId: number | null = null): number {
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

    // already made at the bar? then tell the bar it's cancelled
    const sent = item.sent_qty;
    if (newQty < sent) {
      barCancel(db, item.order_id, [{ name: item.name, note: item.choice, qty: newQty - sent }], userId);
      run(db, 'UPDATE order_items SET sent_qty = ? WHERE id = ?', Math.max(0, newQty), itemId);
    }

    if (newQty <= 0) run(db, 'DELETE FROM order_items WHERE id = ?', itemId);
    else run(db, 'UPDATE order_items SET qty = ?, treat_qty = min(treat_qty, ?) WHERE id = ?', newQty, newQty, itemId);

    recalculateTotals(db, item.order_id);
    deleteIfEmpty(db, item.order_id);
    return item.table_id;
  });
}

/**
 * Treat ("ikram"): one more (+1) or one less (−1) of this line is free for the guest.
 * It still goes to the bar and leaves stock; it is not a sale, its cost is a loss.
 * Returns the table id.
 */
export function changeTreat(db: Db, itemId: number, delta: 1 | -1): number {
  return tx(db, () => {
    const item = one<OrderItem & { table_id: number; kind: string }>(db, `
      SELECT oi.*, o.table_id, t.kind FROM order_items oi
      JOIN orders o ON o.id = oi.order_id AND o.status = 'open'
      JOIN tables t ON t.id = o.table_id
      WHERE oi.id = ?`, itemId);
    if (!item) throw new UserError('Line not found. Refresh the screen.');
    if (item.kind === 'staff') throw new UserError('Staff use is already free.');
    const next = item.treat_qty + delta;
    if (next < 0 || next > item.qty) return item.table_id;
    run(db, 'UPDATE order_items SET treat_qty = ? WHERE id = ?', next, itemId);
    recalculateTotals(db, item.order_id);
    return item.table_id;
  });
}

// ══ Closing an order ═════════════════════════════════════════

export interface PayInput {
  /** cash · card · split (part cash, part card) */
  method: string;
  /** Cash handed over (cash only); null = exact amount */
  received: Qepik | null;
  /** Split: the part paid by card; the rest is cash */
  cardPart?: Qepik | null;
}

/**
 * Discount on an open order, before "Pay": a % of the order (follows the order
 * when items are added) or a fixed amount in qepik. (0, null) = no discount.
 * Sales and profit are counted after the discount.
 */
export function setDiscount(db: Db, tableId: number, percent: number, amount: Qepik | null): void {
  tx(db, () => {
    const table = getTable(db, tableId);
    if (table.kind === 'staff') throw new UserError('Staff use has no discount.');
    const order = openOrder(db, tableId);
    if (!order || order.items.length === 0) throw new UserError('Add items before a discount.');
    if (!Number.isInteger(percent) || percent < 0 || percent > 100) throw new UserError('Choose a discount between 0 and 100%.');
    if (amount !== null && (!Number.isInteger(amount) || amount < 0)) throw new UserError('Enter the discount, for example 2.00.');
    if (amount !== null && amount > order.subtotal) throw new UserError('The discount can’t be more than the order.');
    run(db, 'UPDATE orders SET discount_percent = ?, discount_fixed = ? WHERE id = ?', amount !== null ? 0 : percent, amount ?? 0, order.id);
    recalculateTotals(db, order.id);
  });
}

/**
 * Payment: Cash, Card or Cash + Card. The total already includes any discount
 * (set before with setDiscount). Returns the change (qepik) for cash.
 */
export function pay(db: Db, tableId: number, input: PayInput, userId: number | null = null) {
  return tx(db, () => {
    const table = getTable(db, tableId);
    if (table.kind === 'staff') throw new UserError('Staff orders are not paid. Use "Record staff use".');

    const order = openOrder(db, tableId);
    if (!order || order.items.length === 0) throw new UserError('Nothing to pay: the order is empty.');
    if (!['cash', 'card', 'split'].includes(input.method)) throw new UserError('Choose a payment method.');
    sendNewItems(db, order.id, userId);
    const total = order.total;

    let cash = 0;
    let card = 0;
    let received: Qepik | null = null;
    let change: Qepik = 0;
    if (input.method === 'cash') {
      received = input.received ?? total; // nothing typed → exact amount
      if (received < total) throw new UserError('Cash received is less than the total.');
      change = received - total;
      cash = total;
    } else if (input.method === 'card') {
      card = total;
    } else {
      card = input.cardPart ?? 0;
      if (!Number.isInteger(card) || card <= 0 || card >= total) throw new UserError('Enter the card part: more than 0 and less than the total.');
      cash = total - card;
      received = cash;
    }

    run(db, `
      UPDATE orders SET status = 'paid', paid_at = datetime('now','localtime'),
        payment_method = ?, cash_received = ?, change_given = ?, cash_amount = ?, card_amount = ?, closed_by = ?
      WHERE id = ?`,
      card > 0 ? 'card' : 'cash', received, input.method === 'cash' ? change : null, cash, card, userId, order.id);
    takeFromStock(db, order.id, 'sale');
    printReceipt(db, order.id, table.name, userId);

    return { orderId: order.id, dayNo: order.day_no, total, change, method: input.method, cash, card };
  });
}

/** Staff table: closed without payment, not a sale, only reduces stock. */
export function closeStaff(db: Db, tableId: number, userId: number | null = null) {
  return tx(db, () => {
    const table = getTable(db, tableId);
    if (table.kind !== 'staff') throw new UserError('Only the Staff table can record staff use.');

    const order = openOrder(db, tableId);
    if (!order || order.items.length === 0) throw new UserError('Nothing to record: the order is empty.');

    sendNewItems(db, order.id, userId);
    run(db, "UPDATE orders SET status = 'staff', paid_at = datetime('now','localtime'), closed_by = ? WHERE id = ?", userId, order.id);
    takeFromStock(db, order.id, 'staff');

    return { orderId: order.id, dayNo: order.day_no };
  });
}

/**
 * Cancel: the order is kept as "void" so it shows in reports.
 * wasMade = the bar already made what it got (the guest left, the drink was spilled …):
 * those items are written off as waste (counted products by the piece, ingredients by
 * recipe) with their cost, so the Monthly report shows the loss. Otherwise stock is unchanged.
 */
export function voidOrder(db: Db, tableId: number, userId: number | null = null, wasMade = false): void {
  tx(db, () => {
    const order = openOrder(db, tableId);
    if (!order) return;
    const sent = order.items.filter((i) => i.sent_qty > 0);
    if (sent.length) barCancel(db, order.id, sent.map((i) => ({ name: i.name, note: i.choice, qty: -i.sent_qty })), userId);
    if (wasMade && sent.length) wasteMadeItems(db, order.id, `Cancelled order ${formatOrderNo(order.day_no)}`);
    run(db, "UPDATE orders SET status = 'void', closed_by = ? WHERE id = ?", userId, order.id);
  });
}

/** Writes off what the bar already made for an order (sent_qty) as waste, at the current cost. */
function wasteMadeItems(db: Db, orderId: number, note: string): void {
  const pieces = all<{ product_id: number; qty: number; unit_cost: number }>(db, `
    SELECT oi.product_id, oi.sent_qty AS qty, p.unit_cost FROM order_items oi
    JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = ? AND oi.sent_qty > 0 AND p.track_stock = 1`, orderId);
  for (const { product_id, qty, unit_cost } of pieces) {
    run(db, 'UPDATE products SET stock_qty = stock_qty - ? WHERE id = ?', qty, product_id);
    run(db, 'INSERT INTO stock_moves (product_id, qty_delta, reason, note, cost, order_id) VALUES (?, ?, ?, ?, ?, ?)',
      product_id, -qty, 'waste', note, qty * unit_cost, orderId);
  }
  const used = all<{ ingredient_id: number; total: number; cost_per_1000: number }>(db, `
    SELECT r.ingredient_id, sum(r.qty * oi.sent_qty) AS total, i.cost_per_1000
    FROM order_items oi
    JOIN item_uses r ON r.item_id = oi.id
    JOIN ingredients i ON i.id = r.ingredient_id
    WHERE oi.order_id = ? AND oi.sent_qty > 0
    GROUP BY r.ingredient_id`, orderId);
  for (const { ingredient_id, total, cost_per_1000 } of used) {
    run(db, 'UPDATE ingredients SET stock_qty = stock_qty - ? WHERE id = ?', total, ingredient_id);
    run(db, 'INSERT INTO ingredient_moves (ingredient_id, qty_delta, reason, note, cost, order_id) VALUES (?, ?, ?, ?, ?, ?)',
      ingredient_id, -total, 'waste', note, Math.round((total * cost_per_1000) / 1000), orderId);
  }
}

// ══ After payment (ERP → Sales → order) ═════════════════════

/**
 * Fix how a paid order was paid (the wrong button was pressed at the till):
 * Cash, Card, or Cash + Card with the card part. The total does not change.
 * If the order's shift is already closed, its expected cash is worked out again.
 */
export function fixPayment(db: Db, orderId: number, method: string, cardPart: Qepik | null): void {
  tx(db, () => {
    const order = getOrder(db, orderId);
    if (!order || order.status !== 'paid') throw new UserError('Only a paid order can be changed.');
    if (order.refunded_at) throw new UserError('This order was refunded.');
    let cash = 0;
    let card = 0;
    if (method === 'cash') cash = order.total;
    else if (method === 'card') card = order.total;
    else if (method === 'split') {
      card = cardPart ?? 0;
      if (!Number.isInteger(card) || card <= 0 || card >= order.total) throw new UserError('Enter the card part: more than 0 and less than the total.');
      cash = order.total - card;
    } else throw new UserError('Choose a payment method.');
    run(db, `UPDATE orders SET payment_method = ?, cash_amount = ?, card_amount = ?, cash_received = ?, change_given = NULL WHERE id = ?`,
      card > 0 ? 'card' : 'cash', cash, card, cash || null, orderId);
    refreshClosedShift(db, order.shift_id);
  });
}

/** Where a refund's money comes from */
export type RefundFrom = 'drawer' | 'cash' | 'bank' | 'none';

/**
 * Refund: the guest gets all their money back. The goods were made, so stock stays used:
 * the sale becomes 0, every item a treat (its cost is a loss, "Treats").
 *   Open shift   → from = 'drawer': cash part from the drawer, card part back on the card (as before).
 *   Closed shift → from = 'cash' / 'bank': the money did come and is given back now (money_moves 'refund':
 *                  the order's cash / card part stays on its day, the whole amount leaves the chosen account today);
 *                  from = 'none': the money never came (the shift's expected cash is worked out again).
 */
export function refundOrder(db: Db, orderId: number, note: string, userId: number | null, from: RefundFrom = 'drawer'): void {
  tx(db, () => {
    const order = getOrder(db, orderId);
    if (!order || order.status !== 'paid') throw new UserError('Only a paid order can be refunded.');
    if (order.refunded_at) throw new UserError('This order was already refunded.');
    if (order.total === 0) throw new UserError('Nothing was paid for this order.');
    if (!note.trim()) throw new UserError('Write why the money is given back.');
    const shiftOpen = currentShift(db)?.id === order.shift_id;
    if (shiftOpen !== (from === 'drawer')) {
      throw new UserError(shiftOpen ? 'This order’s shift is open: refund it from the drawer.' : 'Choose where the money goes back from.');
    }
    if (!['drawer', 'cash', 'bank', 'none'].includes(from)) throw new UserError('Choose where the money goes back from.');
    const how = from === 'none' ? 'money never came' : from === 'drawer' ? '' : `given back from ${from} on ${businessDate()}`;
    run(db, 'UPDATE order_items SET treat_qty = qty WHERE order_id = ?', orderId);
    run(db, `UPDATE orders SET subtotal = 0, discount = 0, discount_percent = 0, discount_fixed = 0, total = 0,
        cash_amount = 0, card_amount = 0, cash_received = NULL, change_given = NULL,
        refunded_at = datetime('now', 'localtime'), refunded_amount = ?, refunded_cash = ?, refund_note = ?, refunded_by = ?
      WHERE id = ?`, order.total, from === 'drawer' ? order.cash_amount : 0, how ? `${note.trim()} (${how})` : note.trim(), userId, orderId);
    if (from === 'none') {
      refreshClosedShift(db, order.shift_id);
    } else if (from === 'cash' || from === 'bank') {
      // the money was taken that day (keep it there) and leaves the chosen account today
      const add = (date: string, account: string, amount: number) => {
        if (amount !== 0) {
          run(db, "INSERT INTO money_moves (date, account, amount, kind, note, order_id, created_by) VALUES (?, ?, ?, 'refund', ?, ?, ?)",
            date, account, amount, note.trim(), orderId, userId);
        }
      };
      add(order.business_date, 'cash', order.cash_amount);
      add(order.business_date, 'bank', order.card_amount);
      add(businessDate(), from, -order.total);
    }
  });
}

/** A closed shift's expected cash, worked out again after an order of it changed. */
function refreshClosedShift(db: Db, shiftId: number | null): void {
  if (!shiftId || !getShift(db, shiftId).closed_at) return;
  run(db, 'UPDATE shifts SET expected_cash = ? WHERE id = ?', shiftSummary(db, shiftId).expectedCash, shiftId);
}

// ══ Bar and receipts ════════════════════════════════════════

/** "Send to bar": prints the items added since the last send. Returns how many portions were sent. */
export function sendToBar(db: Db, tableId: number, userId: number | null = null): number {
  return tx(db, () => {
    const order = openOrder(db, tableId);
    if (!order || order.items.length === 0) throw new UserError('Nothing to send: the order is empty.');
    const sent = sendNewItems(db, order.id, userId);
    if (sent === 0) throw new UserError('Everything on this order was already sent.');
    return sent;
  });
}

/** Number of portions on an open order that the bar hasn't seen yet. */
export function unsentCount(order: OrderWithItems | null): number {
  return (order?.items ?? []).reduce((n, i) => n + Math.max(0, i.qty - i.sent_qty), 0);
}

function ticketContext(db: Db, orderId: number, userId: number | null) {
  const row = one<{ table_name: string; day_no: number }>(db,
    'SELECT t.name AS table_name, o.day_no FROM orders o JOIN tables t ON t.id = o.table_id WHERE o.id = ?', orderId)!;
  const cashier = userId ? one<{ name: string }>(db, 'SELECT name FROM users WHERE id = ?', userId)?.name ?? '' : '';
  return { table: row.table_name, orderNo: formatOrderNo(row.day_no), cashier };
}

/** Marks new items as sent and prints them at the bar (if bar tickets are on). */
function sendNewItems(db: Db, orderId: number, userId: number | null): number {
  const fresh = all<{ name: string; choice: string; qty: number; sent_qty: number }>(db,
    'SELECT name, choice, qty, sent_qty FROM order_items WHERE order_id = ? AND qty > sent_qty ORDER BY id', orderId);
  if (fresh.length === 0) return 0;
  run(db, 'UPDATE order_items SET sent_qty = qty WHERE order_id = ? AND qty > sent_qty', orderId);
  const lines: BarLine[] = fresh.map((i) => ({ name: i.name, note: i.choice, qty: i.qty - i.sent_qty }));
  if (getSettings(db).printBar) {
    const ctx = ticketContext(db, orderId, userId);
    enqueue(db, 'bar', `Bar · ${ctx.table} · ${ctx.orderNo}`, barTicket({ ...ctx, lines }));
  }
  return lines.reduce((n, l) => n + l.qty, 0);
}

/** Tells the bar that already-made items are cancelled. */
function barCancel(db: Db, orderId: number, lines: BarLine[], userId: number | null): void {
  if (!getSettings(db).printBar) return;
  const ctx = ticketContext(db, orderId, userId);
  enqueue(db, 'bar', `Bar CANCEL · ${ctx.table} · ${ctx.orderNo}`, barTicket({ ...ctx, lines }));
}

/**
 * The guest's bill before payment: items, discount, treats and the total — nothing else.
 * The order stays open and nothing changes in the reports. Printed whenever asked
 * (also when guest receipts are switched off), on the receipt printer.
 */
export function printBill(db: Db, tableId: number, userId: number | null): void {
  const order = openOrder(db, tableId);
  if (!order || order.items.length === 0) throw new UserError('Nothing to print: the order is empty.');
  const settings = getSettings(db);
  const table = getTable(db, tableId);
  const ctx = ticketContext(db, order.id, userId);
  enqueue(db, 'bill', `Bill · ${table.name} · ${ctx.orderNo}`, receiptTicket({
    header: settings.receiptHeader,
    footer: settings.receiptFooter,
    table: table.name,
    orderNo: ctx.orderNo,
    cashier: ctx.cashier,
    items: order.items.map((i) => ({ name: i.name, note: i.choice, qty: i.qty, unitPrice: i.unit_price, total: i.line_total, treat: i.treat_qty })),
    subtotal: order.subtotal,
    discount: order.discount,
    total: order.total,
    discountPercent: order.discount_percent,
    cash: 0, card: 0, received: null, change: null,
    bill: true,
    logo: settings.printLogo,
  }, settings.paperChars));
}

/** Guest receipt after payment (if receipts are on). */
function printReceipt(db: Db, orderId: number, tableName: string, userId: number | null): void {
  const settings = getSettings(db);
  if (!settings.printReceipt) return;
  const order = getOrder(db, orderId)!;
  const ctx = ticketContext(db, orderId, userId);
  enqueue(db, 'receipt', `Receipt · ${tableName} · ${ctx.orderNo}`, receiptTicket({
    logo: settings.printLogo,
    header: settings.receiptHeader,
    footer: settings.receiptFooter,
    table: tableName,
    orderNo: ctx.orderNo,
    cashier: ctx.cashier,
    items: order.items.map((i) => ({ name: i.name, note: i.choice, qty: i.qty, unitPrice: i.unit_price, total: i.line_total, treat: i.treat_qty })),
    subtotal: order.subtotal,
    discount: order.discount,
    total: order.total,
    discountPercent: order.discount_percent,
    cash: order.cash_amount,
    card: order.card_amount,
    received: order.cash_received,
    change: order.change_given,
  }, settings.paperChars));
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

/**
 * subtotal = sum of the lines; discount = % of it (when a % was chosen) or the fixed
 * amount typed (never more than the subtotal — it comes back when items are added again);
 * total = subtotal − discount.
 */
function recalculateTotals(db: Db, orderId: number): void {
  run(db, `
    UPDATE orders SET subtotal = (SELECT coalesce(sum(unit_price * (qty - treat_qty)), 0) FROM order_items WHERE order_id = orders.id)
    WHERE id = ?`, orderId);
  const o = one<{ subtotal: number; discount_fixed: number; discount_percent: number }>(db,
    'SELECT subtotal, discount_fixed, discount_percent FROM orders WHERE id = ?', orderId)!;
  const discount = o.discount_percent ? Math.round((o.subtotal * o.discount_percent) / 100) : Math.min(o.discount_fixed, o.subtotal);
  run(db, 'UPDATE orders SET discount = ?, total = ? WHERE id = ?', discount, o.subtotal - discount, orderId);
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

