// ─────────────────────────────────────────────────────────────
// REMOVE things from the lists (ERP "Remove" buttons)
//
//   One rule for everything: never used → deleted for good.
//   Used before (sold, in stock history, paid, logged in …) → only hidden,
//   so old receipts and reports keep their names. A hidden thing can be shown
//   again with its "Shown / On the menu / Active" switch.
//
//   Guards (nothing is removed, a message explains why):
//     • an ingredient still in a recipe of a product on the menu
//     • a category that still has products on the menu
//     • a table with an open order; Takeaway and Staff always stay
//     • yourself, or the last admin who can open the ERP
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import { lastTakeaway } from './tables-admin.ts';

export type Removed = 'deleted' | 'hidden';

/** "Deleted" / "Hidden — it has history" — the green message after Remove */
export function removedText(what: string, r: Removed): string {
  return r === 'deleted' ? `${what} deleted` : `${what} hidden — it has history, so it stays in old reports`;
}

const used = (db: Db, sql: string, ...params: (number | string)[]) => Boolean(one(db, `SELECT 1 WHERE EXISTS (${sql})`, ...params));

/** A product or a counted item */
export function removeProduct(db: Db, id: number): Removed {
  return tx(db, () => {
    if (!one(db, 'SELECT 1 FROM products WHERE id = ?', id)) throw new UserError('Product not found.');
    const hasHistory = used(db, 'SELECT 1 FROM order_items WHERE product_id = ?', id)
      || used(db, 'SELECT 1 FROM stock_moves WHERE product_id = ?', id);
    if (hasHistory) {
      run(db, 'UPDATE products SET active = 0 WHERE id = ?', id);
      return 'hidden';
    }
    run(db, 'DELETE FROM recipe_items WHERE product_id = ?', id);
    run(db, 'DELETE FROM product_choices WHERE product_id = ?', id);
    run(db, 'DELETE FROM supplier_items WHERE product_id = ?', id);
    run(db, 'DELETE FROM products WHERE id = ?', id);
    return 'deleted';
  });
}

export function removeIngredient(db: Db, id: number): Removed {
  return tx(db, () => {
    if (!one(db, 'SELECT 1 FROM ingredients WHERE id = ?', id)) throw new UserError('Ingredient not found.');
    const inRecipes = all<{ name: string }>(db, `
      SELECT p.name FROM recipe_items r JOIN products p ON p.id = r.product_id
      WHERE r.ingredient_id = ? AND p.active = 1 ORDER BY p.name`, id);
    if (inRecipes.length) {
      throw new UserError(`Still in the recipe of ${inRecipes.map((p) => p.name).join(', ')}. Take it out of those recipes first.`);
    }
    run(db, 'DELETE FROM recipe_items WHERE ingredient_id = ?', id);   // recipes of hidden products only
    run(db, 'DELETE FROM supplier_items WHERE ingredient_id = ?', id);
    run(db, 'DELETE FROM product_choices WHERE ingredient_id = ?', id);   // can't be chosen any more
    if (used(db, 'SELECT 1 FROM ingredient_moves WHERE ingredient_id = ?', id)
      || used(db, 'SELECT 1 FROM order_item_choices WHERE ingredient_id = ?', id)) {
      run(db, 'UPDATE ingredients SET active = 0 WHERE id = ?', id);
      return 'hidden';
    }
    run(db, 'DELETE FROM ingredients WHERE id = ?', id);
    return 'deleted';
  });
}

export function removeCategory(db: Db, id: number): Removed {
  return tx(db, () => {
    if (!one(db, 'SELECT 1 FROM categories WHERE id = ?', id)) throw new UserError('Category not found.');
    const onMenu = one<{ n: number }>(db, 'SELECT count(*) AS n FROM products WHERE category_id = ? AND active = 1', id)!.n;
    if (onMenu) throw new UserError(`It still has ${onMenu} ${onMenu === 1 ? 'product' : 'products'} on the menu. Move or remove them first.`);
    if (used(db, 'SELECT 1 FROM products WHERE category_id = ?', id)) {
      run(db, 'UPDATE categories SET active = 0 WHERE id = ?', id);
      return 'hidden';
    }
    run(db, 'DELETE FROM categories WHERE id = ?', id);
    return 'deleted';
  });
}

export function removeSupplier(db: Db, id: number): Removed {
  return tx(db, () => {
    if (!one(db, 'SELECT 1 FROM suppliers WHERE id = ?', id)) throw new UserError('Supplier not found.');
    const hasHistory = used(db, 'SELECT 1 FROM supplier_bills WHERE supplier_id = ?', id)
      || used(db, 'SELECT 1 FROM expenses WHERE supplier_id = ?', id);
    if (hasHistory) {
      run(db, 'UPDATE suppliers SET active = 0 WHERE id = ?', id);
      return 'hidden';
    }
    run(db, 'DELETE FROM supplier_items WHERE supplier_id = ?', id);
    run(db, 'DELETE FROM suppliers WHERE id = ?', id);
    return 'deleted';
  });
}

/** A person who can log in. `me` = the admin doing it (can't remove themself). */
export function removeUser(db: Db, id: number, me: number | null): Removed {
  return tx(db, () => {
    const user = one<{ role: string; active: number }>(db, 'SELECT role, active FROM users WHERE id = ?', id);
    if (!user) throw new UserError('Person not found.');
    if (id === me) throw new UserError('You can’t remove yourself.');
    if (user.role === 'admin' && user.active) {
      const others = one<{ n: number }>(db,
        "SELECT count(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND pin_hash IS NOT NULL AND id != ?", id)!.n;
      if (others === 0) throw new UserError('Keep at least one active admin, or nobody can open the ERP.');
    }
    run(db, 'DELETE FROM sessions WHERE user_id = ?', id);   // logged out everywhere
    const hasHistory = used(db, 'SELECT 1 FROM orders WHERE user_id = ?1 OR closed_by = ?1 OR refunded_by = ?1', id)
      || used(db, 'SELECT 1 FROM shifts WHERE opened_by = ?1 OR closed_by = ?1', id)
      || used(db, 'SELECT 1 FROM expenses WHERE person_id = ?1 OR created_by = ?1', id)
      || used(db, 'SELECT 1 FROM supplier_bills WHERE created_by = ?', id);
    if (hasHistory) {
      run(db, 'UPDATE users SET active = 0 WHERE id = ?', id);
      return 'hidden';
    }
    run(db, 'DELETE FROM users WHERE id = ?', id);
    return 'deleted';
  });
}

export function removeTable(db: Db, id: number): Removed {
  return tx(db, () => {
    const table = one<{ kind: string }>(db, 'SELECT kind FROM tables WHERE id = ?', id);
    if (!table) throw new UserError('Table not found.');
    if (table.kind === 'staff') throw new UserError('Staff always stays.');
    if (table.kind === 'takeaway' && lastTakeaway(db, id)) throw new UserError('At least one Takeaway table must stay.');
    if (used(db, "SELECT 1 FROM orders WHERE table_id = ? AND status = 'open'", id)) throw new UserError('This table has an open order. Pay or cancel it first.');
    if (used(db, 'SELECT 1 FROM orders WHERE table_id = ?', id)) {
      run(db, 'UPDATE tables SET active = 0 WHERE id = ?', id);
      return 'hidden';
    }
    run(db, 'DELETE FROM tables WHERE id = ?', id);
    return 'deleted';
  });
}
