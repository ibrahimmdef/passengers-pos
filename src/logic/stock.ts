// ─────────────────────────────────────────────────────────────
// STOCK OF COUNTED ITEMS (ERP → Counted items)
//
// Counted items are products sold by the piece (desserts, Coca-Cola …).
// addCountedItem() creates one with its price, cost, starting stock and supplier.
//
// Stock only changes through a recorded "move":
//   purchase → goods received (+)     waste  → spoiled / thrown away (−)
//   adjust   → correction after a count  sale / staff → written by the POS
// So "why is the stock this number?" always has an answer.
// ─────────────────────────────────────────────────────────────
import { type Db, tx, all, run } from '../database/db.ts';
import { getProduct, saveProduct } from './catalog.ts';
import { setProductSuppliers } from './suppliers.ts';
import { UserError } from './errors.ts';
import { averageCost } from './costs.ts';
import type { Qepik } from './types.ts';

export const LOW_STOCK = 3; // at or below this, show "Low"

export interface StockItem {
  id: number;
  name: string;
  category: string;
  stock_qty: number;
  active: number;
  /** Average purchase cost of one piece, qepik */
  unit_cost: Qepik;
  price: Qepik;
  sku: string | null;
  /** "Bakery, Fine Cup" — who brings it */
  suppliers: string | null;
}

export interface StockMove {
  id: number;
  created_at: string;
  product: string;
  qty_delta: number;
  reason: 'sale' | 'staff' | 'purchase' | 'waste' | 'adjust';
  note: string | null;
  /** Money value of the move: paid for "Received", lost for "Waste" (qepik) */
  cost: Qepik | null;
  /** Daily order number (#007) for sale/staff moves, null for manual moves */
  order_day_no: number | null;
}

/** Counted (track_stock) products and their quantities. */
export function stockList(db: Db): StockItem[] {
  return all<StockItem>(db, `
    SELECT p.id, p.name, c.name AS category, p.stock_qty, p.active, p.unit_cost, p.price, p.sku,
      (SELECT group_concat(s.name, ', ') FROM supplier_items si JOIN suppliers s ON s.id = si.supplier_id WHERE si.product_id = p.id) AS suppliers
    FROM products p
    JOIN categories c ON c.id = p.category_id
    WHERE p.track_stock = 1
    ORDER BY p.active DESC, c.sort, p.name`);
}

export function lowStock(db: Db): StockItem[] {
  return stockList(db).filter((p) => p.active && p.stock_qty <= LOW_STOCK);
}

/** Latest moves (newest first) — of all counted items, or of one. */
export function stockHistory(db: Db, limit = 50, productId: number | null = null): StockMove[] {
  return all<StockMove>(db, `
    SELECT m.id, m.created_at, p.name AS product, m.qty_delta, m.reason, m.note, m.cost, o.day_no AS order_day_no
    FROM stock_moves m
    JOIN products p ON p.id = m.product_id
    LEFT JOIN orders o ON o.id = m.order_id
    WHERE ? IS NULL OR m.product_id = ?
    ORDER BY m.id DESC LIMIT ?`, productId, productId, limit);
}

export interface CountedItemInput {
  name: string;
  categoryId: number;
  price: Qepik | null;
  /** Cost of one piece; null = not known yet (the first delivery sets it) */
  unitCost: Qepik | null;
  /** How many are there now (0 = none yet) */
  startQty: number;
  supplierIds: number[];
  active?: boolean;
}

/** Creates a counted item (id = null) or saves its details. Returns the product id. */
export function saveCountedItem(db: Db, id: number | null, input: CountedItemInput): number {
  if (!Number.isInteger(input.startQty) || input.startQty < 0) throw new UserError('In stock: enter a whole number, for example 12.');
  return tx(db, () => {
    const sku = id === null ? '' : getProduct(db, id).sku ?? '';
    const productId = saveProduct(db, id, {
      name: input.name, categoryId: input.categoryId, price: input.price, sku, trackStock: true, active: input.active ?? true,
    });
    if (input.unitCost !== null) run(db, 'UPDATE products SET unit_cost = ? WHERE id = ?', input.unitCost, productId);
    if (id === null && input.startQty > 0) moveStock(db, productId, 'count', input.startQty, 'Starting stock');
    setProductSuppliers(db, productId, input.supplierIds);
    return productId;
  });
}

export type StockAction = 'receive' | 'waste' | 'count';

/**
 * Manual stock move:
 *   receive 10 → +10 (goods received); with `paid`, updates the average piece cost
 *   waste 2    → −2  (spoiled)
 *   count 7    → counted 7, adjust by the difference
 */
export function moveStock(
  db: Db, productId: number, action: StockAction, qty: number, note: string, paid: Qepik | null = null, billId: number | null = null,
): void {
  if (paid !== null && (paid < 0 || action !== 'receive')) throw new UserError('The amount paid is only for received goods.');
  if (!Number.isInteger(qty) || qty < 0) throw new UserError('Enter a whole number, for example 12.');
  if (action !== 'count' && qty === 0) throw new UserError('Quantity must be more than 0.');

  tx(db, () => {
    const product = getProduct(db, productId);
    if (!product.track_stock) throw new UserError(`${product.name} is not counted in stock.`);

    let delta: number;
    let reason: 'purchase' | 'waste' | 'adjust';
    if (action === 'receive') {
      delta = qty;
      reason = 'purchase';
    } else if (action === 'waste') {
      if (qty > product.stock_qty) throw new UserError(`${product.name}: only ${product.stock_qty} in stock.`);
      delta = -qty;
      reason = 'waste';
    } else {
      delta = qty - product.stock_qty;
      reason = 'adjust';
      if (delta === 0) return; // count matches, nothing to record
    }

    if (paid !== null) {
      run(db, 'UPDATE products SET unit_cost = ? WHERE id = ?', averageCost(product.stock_qty, product.unit_cost, qty, paid, 1), productId);
    }
    run(db, 'UPDATE products SET stock_qty = stock_qty + ? WHERE id = ?', delta, productId);
    // value of the move: what was paid (receive), or what was lost / found (waste, count) at the current piece cost
    const value = reason === 'purchase' ? paid : Math.abs(delta) * product.unit_cost;
    run(db, 'INSERT INTO stock_moves (product_id, qty_delta, reason, note, cost, bill_id) VALUES (?, ?, ?, ?, ?, ?)',
      productId, delta, reason, note.trim() || null, value, billId);
  });
}
