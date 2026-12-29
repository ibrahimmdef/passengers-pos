// ─────────────────────────────────────────────────────────────
// INGREDIENTS AND RECIPES (ERP → Ingredients, Products → Recipe)
//
//   • An ingredient has a stock in g, ml or pcs (beans, milk, cups ...).
//   • A recipe says what one product uses: Latte = 18 g beans + 220 ml milk + 1 cup.
//   • When an order is paid or recorded as staff use, ingredients are taken
//     from stock by recipe × quantity sold.
//   • A sale is NEVER blocked by ingredient stock — stock may go below 0.
//     The ERP shows that in red so someone counts and fixes it.
//   • Stock only changes through a recorded move (same as stock.ts).
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import { isUnit, type Unit } from './units.ts';
import { averageCost } from './costs.ts';
import type { Qepik } from './types.ts';

export interface Ingredient {
  id: number;
  name: string;
  unit: Unit;
  stock_qty: number;
  low_level: number;
  active: number;
  /** Average purchase cost, qepik per 1000 g / ml / pcs */
  cost_per_1000: number;
}

export interface IngredientWithUse extends Ingredient {
  /** How many products use it in their recipe */
  used_in: number;
}

export interface RecipeLine {
  ingredient_id: number;
  name: string;
  unit: Unit;
  qty: number;
}

export interface IngredientMove {
  id: number;
  created_at: string;
  ingredient: string;
  unit: Unit;
  qty_delta: number;
  reason: 'sale' | 'staff' | 'purchase' | 'waste' | 'adjust';
  note: string | null;
  /** Money value of the move (qepik): paid for "Received", lost for "Waste",
   *  lost (count below stock) or extra (count above stock) for "Counted" */
  cost: Qepik | null;
  order_day_no: number | null;
}

// ══ Reading ═════════════════════════════════════════════════

export function listIngredients(db: Db): IngredientWithUse[] {
  return all<IngredientWithUse>(db, `
    SELECT i.*, (SELECT count(*) FROM recipe_items r WHERE r.ingredient_id = i.id) AS used_in
    FROM ingredients i ORDER BY i.active DESC, i.name`);
}

export function getIngredient(db: Db, id: number): Ingredient {
  const ingredient = one<Ingredient>(db, 'SELECT * FROM ingredients WHERE id = ?', id);
  if (!ingredient) throw new UserError('Ingredient not found.');
  return ingredient;
}

/** Active ingredients at or below their low level (including below 0). */
export function lowIngredients(db: Db): Ingredient[] {
  return all<Ingredient>(db, 'SELECT * FROM ingredients WHERE active = 1 AND stock_qty <= low_level ORDER BY stock_qty - low_level, name');
}

export function ingredientHistory(db: Db, limit = 50): IngredientMove[] {
  return all<IngredientMove>(db, `
    SELECT m.id, m.created_at, i.name AS ingredient, i.unit, m.qty_delta, m.reason, m.note, m.cost, o.day_no AS order_day_no
    FROM ingredient_moves m
    JOIN ingredients i ON i.id = m.ingredient_id
    LEFT JOIN orders o ON o.id = m.order_id
    ORDER BY m.id DESC LIMIT ?`, limit);
}

export function getRecipe(db: Db, productId: number): RecipeLine[] {
  return all<RecipeLine>(db, `
    SELECT r.ingredient_id, i.name, i.unit, r.qty FROM recipe_items r
    JOIN ingredients i ON i.id = r.ingredient_id
    WHERE r.product_id = ? ORDER BY i.name`, productId);
}

/** Number of recipe lines per product: Map(productId → count) */
export function recipeCounts(db: Db): Map<number, number> {
  const rows = all<{ product_id: number; n: number }>(db, 'SELECT product_id, count(*) AS n FROM recipe_items GROUP BY product_id');
  return new Map(rows.map((r) => [r.product_id, r.n]));
}

// ══ Editing ═════════════════════════════════════════════════

export interface IngredientInput {
  name: string;
  unit: string;
  lowLevel: number;
  active: boolean;
  /** Purchase cost per 1000 units (per kg / L / 1000 pcs). null = leave as it is */
  costPer1000?: Qepik | null;
}

/** Creates (id = null) or updates an ingredient. The unit can only be set when creating. */
export function saveIngredient(db: Db, id: number | null, input: IngredientInput): number {
  const name = input.name.trim();
  if (!name) throw new UserError('Enter an ingredient name.');
  if (!Number.isInteger(input.lowLevel) || input.lowLevel < 0) throw new UserError('Low level must be a whole number, 0 or more.');
  if (one(db, 'SELECT 1 FROM ingredients WHERE name = ? AND id IS NOT ?', name, id)) throw new UserError(`${name} already exists.`);

  if (id === null) {
    if (!isUnit(input.unit)) throw new UserError('Choose a unit: g, ml or pcs.');
    return run(db, 'INSERT INTO ingredients (name, unit, low_level, active) VALUES (?, ?, ?, ?)',
      name, input.unit, input.lowLevel, input.active ? 1 : 0).id;
  }
  getIngredient(db, id);
  run(db, 'UPDATE ingredients SET name = ?, low_level = ?, active = ? WHERE id = ?', name, input.lowLevel, input.active ? 1 : 0, id);
  if (input.costPer1000 != null) {
    if (input.costPer1000 < 0) throw new UserError('Cost can’t be negative.');
    run(db, 'UPDATE ingredients SET cost_per_1000 = ? WHERE id = ?', input.costPer1000, id);
  }
  return id;
}

/** Sets one recipe line. qty = 0 removes the line. */
export function setRecipeLine(db: Db, productId: number, ingredientId: number, qty: number): void {
  if (!Number.isInteger(qty) || qty < 0) throw new UserError('Enter a whole number, for example 18.');
  if (!one(db, 'SELECT 1 FROM products WHERE id = ?', productId)) throw new UserError('Product not found.');
  getIngredient(db, ingredientId);

  if (qty === 0) {
    run(db, 'DELETE FROM recipe_items WHERE product_id = ? AND ingredient_id = ?', productId, ingredientId);
    return;
  }
  run(db, `
    INSERT INTO recipe_items (product_id, ingredient_id, qty) VALUES (?, ?, ?)
    ON CONFLICT (product_id, ingredient_id) DO UPDATE SET qty = excluded.qty`, productId, ingredientId, qty);
}

export type IngredientAction = 'receive' | 'waste' | 'count';

/**
 * Manual ingredient move:
 *   receive 1000 → +1000 (goods received); with `paid`, updates the average cost
 *                  (deliveries from a supplier come through suppliers.ts with paid + billId)
 *   waste 200    → −200  (spoiled)
 *   count 4500   → counted 4500, adjust by the difference
 */
export function moveIngredient(
  db: Db, id: number, action: IngredientAction, qty: number, note: string, paid: Qepik | null = null, billId: number | null = null,
): void {
  if (paid !== null && (paid < 0 || action !== 'receive')) throw new UserError('The amount paid is only for received goods.');
  if (!Number.isInteger(qty) || qty < 0) throw new UserError('Enter a whole number, for example 1000.');
  if (action !== 'count' && qty === 0) throw new UserError('Quantity must be more than 0.');

  tx(db, () => {
    const ingredient = getIngredient(db, id);
    let delta: number;
    let reason: 'purchase' | 'waste' | 'adjust';
    if (action === 'receive') {
      delta = qty;
      reason = 'purchase';
    } else if (action === 'waste') {
      delta = -qty;
      reason = 'waste';
    } else {
      delta = qty - ingredient.stock_qty;
      reason = 'adjust';
      if (delta === 0) return; // count matches, nothing to record
    }
    if (paid !== null) {
      const newCost = averageCost(ingredient.stock_qty, ingredient.cost_per_1000, qty, paid, 1000);
      run(db, 'UPDATE ingredients SET cost_per_1000 = ? WHERE id = ?', newCost, id);
    }
    run(db, 'UPDATE ingredients SET stock_qty = stock_qty + ? WHERE id = ?', delta, id);
    // value of the move: what was paid (receive), or what was lost / found (waste, count) at the current average cost
    const value = reason === 'purchase' ? paid : Math.round((Math.abs(delta) * ingredient.cost_per_1000) / 1000);
    run(db, 'INSERT INTO ingredient_moves (ingredient_id, qty_delta, reason, note, cost, bill_id) VALUES (?, ?, ?, ?, ?, ?)',
      id, delta, reason, note.trim() || null, value, billId);
  });
}

// ══ Used by orders.ts when an order is closed ═══════════════

/**
 * Takes the ingredients of every product on the order out of stock (recipe + the guest's choices, × qty sold).
 * Must be called inside the order's transaction.
 */
export function useIngredientsForOrder(db: Db, orderId: number, reason: 'sale' | 'staff'): void {
  const usage = all<{ ingredient_id: number; total: number }>(db, `
    SELECT r.ingredient_id, sum(r.qty * oi.qty) AS total
    FROM order_items oi
    JOIN item_uses r ON r.item_id = oi.id
    WHERE oi.order_id = ?
    GROUP BY r.ingredient_id`, orderId);

  for (const { ingredient_id, total } of usage) {
    run(db, 'UPDATE ingredients SET stock_qty = stock_qty - ? WHERE id = ?', total, ingredient_id);
    run(db, 'INSERT INTO ingredient_moves (ingredient_id, qty_delta, reason, order_id) VALUES (?, ?, ?, ?)',
      ingredient_id, -total, reason, orderId);
  }
}
