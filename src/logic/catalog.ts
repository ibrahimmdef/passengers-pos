// ─────────────────────────────────────────────────────────────
// MENU: categories and products (ERP → Products)
//
//   • Products are never deleted, only hidden — old receipts keep their names.
//   • Changing a price does not change old receipts (each line stores the price at sale time).
//   • Product codes fill in by themselves: letters from the category's English name
//     + the next number, e.g. Coffee → CF-09, Desserts → DS-06, Tea → TE-01.
//     renumberCodes() gives every product a code in this style (button on Products).
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import type { Category, Product, Qepik } from './types.ts';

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
  if (one(db, 'SELECT 1 FROM categories WHERE name = ?', clean)) throw new UserError(`${clean} already exists.`);
  const nextSort = one<{ n: number }>(db, 'SELECT coalesce(max(sort), -1) + 1 AS n FROM categories')!.n;
  run(db, 'INSERT INTO categories (name, sort) VALUES (?, ?)', clean, nextSort);
}

export function renameCategory(db: Db, id: number, name: string): void {
  const clean = name.trim();
  if (!clean) throw new UserError('Category name can’t be empty.');
  if (one(db, 'SELECT 1 FROM categories WHERE name = ? AND id != ?', clean, id)) throw new UserError(`${clean} already exists.`);
  run(db, 'UPDATE categories SET name = ? WHERE id = ?', clean, id);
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

/**
 * Gives every product a fresh code in menu order: CF-01, CF-02 … DS-01 …
 * (codes are only labels — receipts and reports don't use them). Returns how many changed.
 */
export function renumberCodes(db: Db): number {
  return tx(db, () => {
    const prefixes = categoryPrefixes(db);
    const products = all<{ id: number; category_id: number; sku: string | null }>(db, `
      SELECT p.id, p.category_id, p.sku FROM products p JOIN categories c ON c.id = p.category_id
      ORDER BY c.sort, c.name, p.active DESC, p.sort, p.id`);
    const counter = new Map<number, number>();
    const fresh = products.map((p) => {
      const n = (counter.get(p.category_id) ?? 0) + 1;
      counter.set(p.category_id, n);
      return { ...p, code: `${prefixes.get(p.category_id)}-${String(n).padStart(2, '0')}` };
    });
    // clear first so the new codes never clash with old ones on the way (sku is UNIQUE)
    run(db, 'UPDATE products SET sku = NULL');
    for (const p of fresh) run(db, 'UPDATE products SET sku = ? WHERE id = ?', p.code, p.id);
    return fresh.filter((p) => p.sku !== p.code).length;
  });
}
