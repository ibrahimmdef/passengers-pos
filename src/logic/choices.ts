// ─────────────────────────────────────────────────────────────
// GUEST CHOICES: a drink whose syrups the guest chooses (Lemonade)
//
//   • ERP → product → "Guest chooses": how many (2), how much of each (25 ml), from which syrups.
//   • The fixed part (sparkling water, lemon) stays in the normal recipe.
//   • POS: the product opens a window; the same syrup twice = double (50 ml).
//   • The chosen syrups are kept with the order line and leave stock with the recipe
//     (view item_uses, migration 020); the cost of the line counts them too.
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import type { Product } from './types.ts';
import { formatQty, type Unit } from './units.ts';

export interface Choice {
  id: number;
  /** "Mango" (the word "syrup" is left out) */
  name: string;
  unit: Unit;
  stock_qty: number;
  cost_per_1000: number;
}

export const MAX_CHOICES = 4;

const shortName = (name: string) => name.replace(/\s+syrup$/i, '');

/** What can be chosen for a product now (hidden ingredients left out). */
export function choicesOf(db: Db, productId: number): Choice[] {
  return all<Choice>(db, `
    SELECT i.id, i.name, i.unit, i.stock_qty, i.cost_per_1000 FROM product_choices c
    JOIN ingredients i ON i.id = c.ingredient_id
    WHERE c.product_id = ? AND i.active = 1 ORDER BY i.name`, productId).map((c) => ({ ...c, name: shortName(c.name) }));
}

/** ERP form: every syrup (and anything already on the list), ticked or not. Nothing saved yet → all ticked. */
export function choiceOptions(db: Db, productId: number): (Choice & { on: boolean })[] {
  const list = all<Choice & { chosen: number }>(db, `
    SELECT i.id, i.name, i.unit, i.stock_qty, i.cost_per_1000,
      EXISTS (SELECT 1 FROM product_choices c WHERE c.product_id = ? AND c.ingredient_id = i.id) AS chosen
    FROM ingredients i WHERE i.active = 1 ORDER BY i.name`, productId)
    .filter((i) => i.chosen || /syrup$/i.test(i.name));
  const none = !list.some((i) => i.chosen);
  return list.map((i) => ({ ...i, name: shortName(i.name), on: none || i.chosen === 1 }));
}

/** Saves "Guest chooses". count = 0 turns it off (the list is kept for next time). */
export function saveChoices(db: Db, productId: number, count: number, qty: number, ingredientIds: number[]): void {
  const product = one<Product>(db, 'SELECT * FROM products WHERE id = ?', productId);
  if (!product) throw new UserError('Product not found.');
  if (!Number.isInteger(count) || count < 0 || count > MAX_CHOICES) throw new UserError(`Choose a number from 0 to ${MAX_CHOICES}.`);
  if (count > 0) {
    if (product.track_stock) throw new UserError('This item is counted by the piece. Turn off “Count in stock” first.');
    if (!Number.isInteger(qty) || qty <= 0) throw new UserError('Write how much of each goes in, for example 25.');
    if (ingredientIds.length === 0) throw new UserError('Tick at least one syrup.');
  }
  tx(db, () => {
    run(db, 'UPDATE products SET choose_count = ?, choose_qty = ? WHERE id = ?', count, count ? qty : product.choose_qty, productId);
    if (count === 0) return;
    run(db, 'DELETE FROM product_choices WHERE product_id = ?', productId);
    for (const id of new Set(ingredientIds)) {
      if (!one(db, 'SELECT 1 FROM ingredients WHERE id = ? AND active = 1', id)) throw new UserError('Ingredient not found. Refresh the page.');
      run(db, 'INSERT INTO product_choices (product_id, ingredient_id) VALUES (?, ?)', productId, id);
    }
  });
}

/**
 * Checks what the guest chose and returns it ready for the order line:
 * [Mango, Kiwi] → "Kiwi 25 ml + Mango 25 ml"; [Mango, Mango] → "Mango 50 ml".
 */
export function resolveChoice(db: Db, product: Product, ids: number[]): { text: string; uses: { id: number; qty: number }[] } {
  if (product.choose_count === 0) return { text: '', uses: [] };
  if (ids.length !== product.choose_count) throw new UserError(`${product.name}: choose ${product.choose_count} ${product.choose_count === 1 ? 'syrup' : 'syrups'}.`);
  const allowed = choicesOf(db, product.id);
  const uses = allowed.map((c) => ({ ...c, qty: ids.filter((id) => id === c.id).length * product.choose_qty })).filter((c) => c.qty > 0);
  if (uses.reduce((n, u) => n + u.qty, 0) !== product.choose_count * product.choose_qty) {
    throw new UserError(`${product.name}: one of these can’t be chosen any more. Open the window again.`);
  }
  return {
    text: uses.map((u) => `${u.name} ${formatQty(u.qty, u.unit)}`).join(' + '),
    uses: uses.map((u) => ({ id: u.id, qty: u.qty })),
  };
}
