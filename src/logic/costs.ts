// ─────────────────────────────────────────────────────────────
// COSTS: what one portion of a product costs us
//
//   • Ingredient cost is kept per 1000 base units (per kg, per L, per 1000 pcs).
//   • Counted items (desserts) have a cost per piece.
//   • Product cost = piece cost (if counted) + Σ recipe qty × ingredient cost.
//   • When goods are received with the amount paid, the cost becomes the
//     weighted average of what was in stock and what just arrived.
//   • When an order is closed, each line's cost is frozen on the line, so later
//     price changes never rewrite past profit.
// ─────────────────────────────────────────────────────────────
import { type Db, all, one, run } from '../database/db.ts';
import type { Qepik } from './types.ts';
import type { Unit } from './units.ts';

export interface CostLine {
  name: string;
  unit: Unit;
  qty: number;
  cost: Qepik;
}

export interface ProductCost {
  /** Total cost of one portion */
  total: Qepik;
  /** Piece cost for counted items, 0 otherwise */
  piece: Qepik;
  /** Recipe lines with their share of the cost */
  lines: CostLine[];
  /** True if a recipe ingredient (or the counted item) has no cost yet */
  incomplete: boolean;
}

/** Cost of one portion of a product, with a breakdown. */
export function productCost(db: Db, productId: number): ProductCost {
  const product = one<{ track_stock: number; unit_cost: number }>(db,
    'SELECT track_stock, unit_cost FROM products WHERE id = ?', productId);
  const piece = product?.track_stock ? product.unit_cost : 0;

  const lines = all<{ name: string; unit: Unit; qty: number; cost_per_1000: number }>(db, `
    SELECT i.name, i.unit, r.qty, i.cost_per_1000 FROM recipe_items r
    JOIN ingredients i ON i.id = r.ingredient_id
    WHERE r.product_id = ? ORDER BY i.name`, productId);

  // syrups the guest chooses (Lemonade): the average of what can be chosen; the exact cost is counted on the sale
  const guest = one<{ n: number; qty: number; avg: number | null; free: number }>(db, `
    SELECT p.choose_count AS n, p.choose_qty AS qty, avg(i.cost_per_1000) AS avg, count(CASE WHEN i.cost_per_1000 = 0 THEN 1 END) AS free
    FROM products p LEFT JOIN product_choices c ON c.product_id = p.id LEFT JOIN ingredients i ON i.id = c.ingredient_id AND i.active = 1
    WHERE p.id = ?`, productId);
  if (guest?.n) lines.push({ name: 'Syrups the guest chooses (average)', unit: 'ml', qty: guest.n * guest.qty, cost_per_1000: guest.avg ?? 0 });

  const costLines = lines.map((l) => ({ name: l.name, unit: l.unit, qty: l.qty, cost: Math.round((l.qty * l.cost_per_1000) / 1000) }));
  const recipeTotal = Math.round(lines.reduce((sum, l) => sum + l.qty * l.cost_per_1000, 0) / 1000);
  const incomplete = lines.some((l) => l.cost_per_1000 === 0) || Boolean(guest?.n && guest.free) || (Boolean(product?.track_stock) && piece === 0);

  return { total: piece + recipeTotal, piece, lines: costLines, incomplete };
}

/** Cost of one portion for every product: Map(productId → cost) */
export function allProductCosts(db: Db): Map<number, ProductCost> {
  const ids = all<{ id: number }>(db, 'SELECT id FROM products');
  return new Map(ids.map(({ id }) => [id, productCost(db, id)]));
}

/** Margin in percent: price 5.80, cost 0.92 → 84. Null if there is no price. */
export function marginPercent(price: Qepik, cost: Qepik): number | null {
  if (price <= 0) return null;
  return Math.round(((price - cost) / price) * 100);
}

/**
 * Weighted average after receiving goods.
 *   in stock 2000 g at 30.00 ₼/kg, receive 5000 g for 160.00 ₼
 *   → (2000 × 3000 + 16000 × 1000) / 7000 = 3143 → 31.43 ₼/kg
 * Stock below zero counts as zero (those portions were already sold).
 * `per` is 1000 for ingredients (cost per 1000 units) and 1 for pieces.
 */
export function averageCost(stockQty: number, currentCost: number, receivedQty: number, paid: Qepik, per: 1 | 1000): number {
  const onHand = Math.max(0, stockQty);
  const total = onHand + receivedQty;
  if (total <= 0) return currentCost;
  return Math.round((onHand * currentCost + paid * per) / total);
}

/** Freezes each line's unit cost on a closed order. Call inside the closing transaction. */
export function freezeOrderCosts(db: Db, orderId: number): void {
  // recipe + what the guest really chose (item_uses) + the piece cost of counted items
  const lines = all<{ id: number; piece: number; used: number }>(db, `
    SELECT oi.id, CASE WHEN p.track_stock = 1 THEN p.unit_cost ELSE 0 END AS piece,
      (SELECT coalesce(sum(u.qty * i.cost_per_1000), 0) FROM item_uses u JOIN ingredients i ON i.id = u.ingredient_id WHERE u.item_id = oi.id) AS used
    FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?`, orderId);
  for (const line of lines) {
    run(db, 'UPDATE order_items SET unit_cost = ? WHERE id = ?', line.piece + Math.round(line.used / 1000), line.id);
  }
}
