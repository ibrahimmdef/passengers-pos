// ─────────────────────────────────────────────────────────────
// MENU: categories and products (ERP → Products)
//
//   • Remove (logic/remove.ts): a product never sold is deleted; a sold one is only
//     hidden — old receipts keep their names. Same for categories.
//   • Changing a price does not change old receipts (each line stores the price at sale time).
//   • Product codes fill in by themselves: letters from the category's English name
//     + the next number, e.g. Coffee → CF-09, Desserts → DS-06, Tea → TE-01.
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import type { Category, Product, Qepik } from './types.ts';

// ── One button for many kinds ──
// Products named "Syrup: Vanilla", "Syrup: Caramel" … share one "Syrup" button on the POS;
// pressing it asks which one. Each kind stays a product of its own (price, recipe, stock).

/** "Syrup: Vanilla" → { group: 'Syrup', kind: 'Vanilla' }; a name without ": " → null */
export function splitKind(name: string): { group: string; kind: string } | null {
  const m = /^([^:]+?)\s*:\s+(.+)$/.exec(name.trim());
  return m ? { group: m[1]!, kind: m[2]! } : null;
}

export type MenuTile = { product: Product } | { group: string; products: Product[] };

/** What the POS shows for a category: single products, and groups at the place of their first kind. */
export function menuTiles(products: Product[]): MenuTile[] {
  const kinds = new Map<string, Product[]>();
  for (const p of products) {
    const g = splitKind(p.name)?.group;
    if (g) kinds.set(g, [...(kinds.get(g) ?? []), p]);
  }
  const tiles: MenuTile[] = [];
  for (const p of products) {
    const g = splitKind(p.name)?.group;
    const list = g ? kinds.get(g)! : [];
    if (!g || list.length < 2) tiles.push({ product: p });
    else if (list[0] === p) tiles.push({ group: g, products: list });
  }
  return tiles;
}

export interface ProductRow extends Product {
  category: string;
}

export function listCategories(db: Db): Category[] {
  return all<Category>(db, 'SELECT * FROM categories ORDER BY sort, name');
}

/** All products (hidden ones too), with their category name. */
export function listProducts(db: Db): ProductRow[] {
  return all<ProductRow>(db, `
    SELECT p.*, c.name AS category FROM products p
    JOIN categories c ON c.id = p.category_id
    ORDER BY c.sort, c.name, p.sort, p.name`);
}

export function getProduct(db: Db, id: number): Product {
  const product = one<Product>(db, 'SELECT * FROM products WHERE id = ?', id);
  if (!product) throw new UserError('Product not found.');
  return product;
}

export interface ProductInput {
  name: string;
  categoryId: number;
  price: Qepik | null;
  sku: string;
  trackStock: boolean;
  active: boolean;
  /** Cost of one piece for counted items. null = leave as it is */
  unitCost?: Qepik | null;
}

/** Creates a product (id = null) or updates an existing one. Returns the product id. */
export function saveProduct(db: Db, id: number | null, input: ProductInput): number {
  const name = input.name.trim();
  if (!name) throw new UserError('Enter a product name.');
  if (input.price === null) throw new UserError('Enter a valid price, for example 4.50.');
  if (!one(db, 'SELECT 1 FROM categories WHERE id = ?', input.categoryId)) throw new UserError('Choose a category.');
  return tx(db, () => {
    // empty code → the next code of the category (CF-09)
    const sku = input.sku.trim().toUpperCase() || nextSku(db, input.categoryId);
    if (sku) {
      const clash = one<{ id: number }>(db, 'SELECT id FROM products WHERE sku = ? AND id IS NOT ?', sku, id);
      if (clash) throw new UserError(`Code ${sku} is already used by another product.`);
    }
    if (id === null) {
      const nextSort = one<{ n: number }>(db,
        'SELECT coalesce(max(sort), -1) + 1 AS n FROM products WHERE category_id = ?', input.categoryId)!.n;
      return run(db, `
        INSERT INTO products (category_id, name, sku, price, track_stock, active, sort)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
        input.categoryId, name, sku, input.price, input.trackStock ? 1 : 0, input.active ? 1 : 0, nextSort).id;
    }
    getProduct(db, id);
    run(db, `
      UPDATE products SET category_id = ?, name = ?, sku = ?, price = ?, track_stock = ?, active = ?
      WHERE id = ?`,
      input.categoryId, name, sku, input.price, input.trackStock ? 1 : 0, input.active ? 1 : 0, id);
    if (input.unitCost != null) run(db, 'UPDATE products SET unit_cost = ? WHERE id = ?', input.unitCost, id);
    return id;
  });
}

export function addCategory(db: Db, name: string): void {
  const clean = name.trim();
  if (!clean) throw new UserError('Enter a category name.');
  const existing = one<{ id: number; active: number }>(db, 'SELECT id, active FROM categories WHERE name = ?', clean);
  if (existing && !existing.active) {   // it was hidden: show it again
    run(db, 'UPDATE categories SET active = 1 WHERE id = ?', existing.id);
    return;
  }
  if (existing) throw new UserError(`${clean} already exists.`);
  const nextSort = one<{ n: number }>(db, 'SELECT coalesce(max(sort), -1) + 1 AS n FROM categories')!.n;
  run(db, 'INSERT INTO categories (name, sort) VALUES (?, ?)', clean, nextSort);
}

export function renameCategory(db: Db, id: number, name: string): void {
  const clean = name.trim();
  if (!clean) throw new UserError('Category name can’t be empty.');
  if (one(db, 'SELECT 1 FROM categories WHERE name = ? AND id != ?', clean, id)) throw new UserError(`${clean} already exists.`);
  run(db, 'UPDATE categories SET name = ?, active = 1 WHERE id = ?', clean, id);   // renaming a hidden one shows it again
}

// ── Product codes ────────────────────────────────────────────

const CODE = /^([A-Z]{1,4})-(\d+)$/;

/** "Şirniyyat" → "SIRNIYYAT": letters only, Azerbaijani letters made plain */
function plainLetters(name: string): string {
  const map: Record<string, string> = { Ə: 'E', Ö: 'O', Ü: 'U', I: 'I', İ: 'I', Ş: 'S', Ç: 'C', Ğ: 'G' };
  return name.toLocaleUpperCase('az').split('').map((ch) => map[ch] ?? ch).join('')
    .normalize('NFD').replace(/[^A-Z]/g, '');
}

/**
 * Code letters of every category, from its (English) name: the first letter and the
 * next consonant — Coffee → CF, Cold → CL, Cocktails → CK, Desserts → DS, Tea → TE.
 * Each category gets letters no other category has (in menu order).
 */
function categoryPrefixes(db: Db): Map<number, string> {
  const out = new Map<number, string>();
  const taken = new Set<string>();
  for (const c of listCategories(db)) {
    const letters = plainLetters(c.name) || 'P';
    const first = letters[0]!;
    const rest = letters.slice(1).split('');
    const consonants = rest.filter((ch) => !'AEIOU'.includes(ch) && ch !== first);
    const candidates = [...consonants, ...rest].map((ch) => first + ch);
    const prefix = candidates.find((p) => !taken.has(p)) ?? `${first}${c.id}`;
    taken.add(prefix);
    out.set(c.id, prefix);
  }
  return out;
}

export function categoryPrefix(db: Db, categoryId: number): string {
  return categoryPrefixes(db).get(categoryId) ?? 'P';
}

/** The next free code of a category: highest number with its letters + 1 → "CF-09". */
export function nextSku(db: Db, categoryId: number): string {
  const prefix = categoryPrefix(db, categoryId);
  let max = 0;
  for (const r of all<{ sku: string }>(db, 'SELECT sku FROM products WHERE sku LIKE ?', `${prefix}-%`)) {
    const m = CODE.exec(r.sku);
    if (m && m[1] === prefix) max = Math.max(max, Number(m[2]));
  }
  return `${prefix}-${String(max + 1).padStart(2, '0')}`;
}

/** Next code for every category — the product form shows it as soon as a category is chosen. */
export function nextSkus(db: Db): Record<number, string> {
  return Object.fromEntries(listCategories(db).map((c) => [c.id, nextSku(db, c.id)]));
}
