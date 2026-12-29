// ─────────────────────────────────────────────────────────────
// SUPPLIERS: who we buy from, what they bring, what we owe them
//
//   • Each supplier has a list of what they bring (ingredients and counted
//     items): Milk farm → Milk; Fine Cup → Syrup, Coca-Cola. The delivery form
//     offers only these; anything else can be added to their list.
//   • Delivery = goods arrived: stock goes up (with the price, so the average
//     cost updates) and we owe the supplier the total. Optionally paid at once.
//     No price (empty or 0): stock still goes up, we owe nothing, the cost stays as it was.
//   • Payment  = we paid them (all or part) → an expense in the "Suppliers"
//     category, in cash or by bank → we owe less. From the POS drawer it is
//     written with "Cash out" → Supplier (expenses.cashOut).
//   • Owed = all deliveries − all payments. Below zero means we paid ahead.
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import { businessDate } from './money.ts';
import { addExpense } from './expenses.ts';
import { moveIngredient, getIngredient, saveIngredient } from './ingredients.ts';
import { moveStock } from './stock.ts';
import { formatQty, type Unit } from './units.ts';
import type { Qepik } from './types.ts';

export interface Supplier {
  id: number;
  name: string;
  phone: string;
  note: string;
  active: number;
  /** goods taken − payments */
  owed: Qepik;
  /** Date of the last goods or payment */
  last_date: string | null;
}

const SELECT = `
  SELECT s.*,
    (SELECT coalesce(sum(amount), 0) FROM supplier_bills WHERE supplier_id = s.id)
      - (SELECT coalesce(sum(amount), 0) FROM expenses WHERE supplier_id = s.id) AS owed,
    max(
      coalesce((SELECT max(date) FROM supplier_bills WHERE supplier_id = s.id), ''),
      coalesce((SELECT max(date) FROM expenses WHERE supplier_id = s.id), '')
    ) AS last_date
  FROM suppliers s`;

export function listSuppliers(db: Db): Supplier[] {
  return all<Supplier>(db, `${SELECT} ORDER BY s.active DESC, s.name`).map((s) => ({ ...s, last_date: s.last_date || null }));
}

export function getSupplier(db: Db, id: number): Supplier {
  const s = one<Supplier>(db, `${SELECT} WHERE s.id = ?`, id);
  if (!s) throw new UserError('Supplier not found.');
  return { ...s, last_date: s.last_date || null };
}

export interface SupplierInput {
  name: string;
  phone: string;
  note: string;
  active: boolean;
}

export function saveSupplier(db: Db, id: number | null, input: SupplierInput): number {
  const name = input.name.trim();
  if (!name) throw new UserError('Enter the supplier’s name.');
  if (one(db, 'SELECT 1 FROM suppliers WHERE name = ? AND id IS NOT ?', name, id)) throw new UserError(`${name} already exists.`);
  if (id === null) {
    return run(db, 'INSERT INTO suppliers (name, phone, note) VALUES (?, ?, ?)', name, input.phone.trim(), input.note.trim()).id;
  }
  getSupplier(db, id);
  run(db, 'UPDATE suppliers SET name = ?, phone = ?, note = ?, active = ? WHERE id = ?', name, input.phone.trim(), input.note.trim(), input.active ? 1 : 0, id);
  return id;
}

function checkDate(date: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new UserError('Choose a date.');
  if (date > businessDate()) throw new UserError('The date can’t be in the future.');
}

// ══ What a supplier brings ══════════════════════════════════

export type ItemKind = 'ingredient' | 'product';

export interface SupplierItem {
  kind: ItemKind;
  id: number;
  name: string;
  /** Counted items are always pieces */
  unit: Unit;
  stock_qty: number;
  /** What came last time from this supplier (base units) and what it cost — the order form starts with these */
  last_qty?: number | null;
  last_price?: Qepik | null;
}

const ITEMS = `
  SELECT 'ingredient' AS kind, i.id, i.name, i.unit, i.stock_qty, i.active FROM ingredients i
  UNION ALL
  SELECT 'product', p.id, p.name, 'pcs', p.stock_qty, p.active FROM products p WHERE p.track_stock = 1`;

/** What this supplier brings us */
export function supplierItems(db: Db, supplierId: number): SupplierItem[] {
  const last = (col: string) => `CASE x.kind
      WHEN 'ingredient' THEN (SELECT m.${col} FROM ingredient_moves m JOIN supplier_bills b ON b.id = m.bill_id
        WHERE b.supplier_id = si.supplier_id AND m.ingredient_id = x.id ORDER BY m.id DESC LIMIT 1)
      ELSE (SELECT m.${col} FROM stock_moves m JOIN supplier_bills b ON b.id = m.bill_id
        WHERE b.supplier_id = si.supplier_id AND m.product_id = x.id ORDER BY m.id DESC LIMIT 1) END`;
  return all<SupplierItem>(db, `
    SELECT x.kind, x.id, x.name, x.unit, x.stock_qty, ${last('qty_delta')} AS last_qty, ${last('cost')} AS last_price
    FROM (${ITEMS}) x
    JOIN supplier_items si ON si.supplier_id = ?
      AND ((x.kind = 'ingredient' AND si.ingredient_id = x.id) OR (x.kind = 'product' AND si.product_id = x.id))
    ORDER BY x.name`, supplierId);
}

const column = (kind: string) => {
  if (kind === 'ingredient') return 'ingredient_id';
  if (kind === 'product') return 'product_id';
  throw new UserError('Choose an item.');
};

export function addSupplierItem(db: Db, supplierId: number, kind: string, itemId: number): void {
  getSupplier(db, supplierId);
  const col = column(kind);
  if (!one(db, `SELECT 1 FROM (${ITEMS}) WHERE kind = ? AND id = ?`, kind, itemId)) throw new UserError('Choose an item.');
  run(db, `INSERT INTO supplier_items (supplier_id, ${col}) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM supplier_items WHERE supplier_id = ? AND ${col} = ?)`,
    supplierId, itemId, supplierId, itemId);
}

/** A new ingredient made on the supplier's page: created and put on their list in one step. */
export function addNewItem(db: Db, supplierId: number, input: { name: string; unit: string; lowLevel: number }): number {
  return tx(db, () => {
    getSupplier(db, supplierId);
    const same = one<{ active: number }>(db, 'SELECT active FROM ingredients WHERE name = ?', input.name.trim());
    if (same) {
      throw new UserError(same.active
        ? `${input.name.trim()} already exists. Tick it in “Edit items”.`
        : `${input.name.trim()} exists but is hidden. Turn it on in Ingredients first.`);
    }
    const id = saveIngredient(db, null, { ...input, active: true });
    addSupplierItem(db, supplierId, 'ingredient', id);
    return id;
  });
}

/** Every ingredient and counted item in use — to choose what a supplier brings */
export function allItems(db: Db): SupplierItem[] {
  return all<SupplierItem>(db, `SELECT kind, id, name, unit, stock_qty FROM (${ITEMS}) WHERE active = 1 ORDER BY kind, name`);
}

/** Sets what a supplier brings (keys like "ingredient:3", "product:12"); everything else comes off their list. */
export function setSupplierItems(db: Db, supplierId: number, keys: string[]): void {
  tx(db, () => {
    getSupplier(db, supplierId);
    run(db, 'DELETE FROM supplier_items WHERE supplier_id = ?', supplierId);
    for (const key of new Set(keys)) {
      const [kind = '', id = ''] = key.split(':');
      addSupplierItem(db, supplierId, kind, Number(id));
    }
  });
}

/** Suppliers that bring this counted item (ids) */
export function productSuppliers(db: Db, productId: number): number[] {
  return all<{ id: number }>(db, 'SELECT supplier_id AS id FROM supplier_items WHERE product_id = ?', productId).map((r) => r.id);
}

/** Sets who brings a counted item (from the counted item form). */
export function setProductSuppliers(db: Db, productId: number, supplierIds: number[]): void {
  tx(db, () => {
    run(db, 'DELETE FROM supplier_items WHERE product_id = ?', productId);
    for (const id of new Set(supplierIds)) addSupplierItem(db, id, 'product', productId);
  });
}

/** Suppliers that bring this ingredient (ids) */
export function ingredientSuppliers(db: Db, ingredientId: number): number[] {
  return all<{ id: number }>(db, 'SELECT supplier_id AS id FROM supplier_items WHERE ingredient_id = ?', ingredientId).map((r) => r.id);
}

/** Sets who brings an ingredient (from the ingredient form). */
export function setIngredientSuppliers(db: Db, ingredientId: number, supplierIds: number[]): void {
  tx(db, () => {
    getIngredient(db, ingredientId);
    run(db, 'DELETE FROM supplier_items WHERE ingredient_id = ?', ingredientId);
    for (const id of new Set(supplierIds)) addSupplierItem(db, id, 'ingredient', ingredientId);
  });
}

// ══ Deliveries ═══════════════════════════════════════════════

export interface DeliveryLine {
  kind: ItemKind;
  id: number;
  /** In base units: g, ml, pcs */
  qty: number;
  /** What this line costs in total (qepik); null = price not known */
  price: Qepik | null;
}

export interface DeliveryInput {
  lines: DeliveryLine[];
  /** Goods that are not counted in stock (cleaning things …), qepik */
  other: Qepik | null;
  note: string;
  date: string;
  /** Paid at once (all or part), qepik — 0 / null = not paid yet */
  paidNow: Qepik | null;
  /** Paid the whole delivery at once (instead of paidNow) */
  paidInFull?: boolean;
  paidFrom: string;
}

/** How the last delivery was paid: 'cash' / 'bank', or '' (not paid then) — the order form starts with it. */
export function lastPaidFrom(db: Db, supplierId: number): string {
  const bill = one<{ date: string }>(db, 'SELECT date FROM supplier_bills WHERE supplier_id = ? ORDER BY id DESC LIMIT 1', supplierId);
  if (!bill) return '';
  return one<{ paid_from: string }>(db, `
    SELECT paid_from FROM expenses WHERE supplier_id = ? AND date = ? AND note = 'Paid on delivery' ORDER BY id DESC LIMIT 1`,
    supplierId, bill.date)?.paid_from ?? '';
}

/**
 * Goods arrived from a supplier: stock goes up (the price updates the average cost),
 * we owe them the total, and what was paid at once is written down as an expense.
 * Returns the delivery (bill) id.
 */
export function receiveDelivery(db: Db, supplierId: number, input: DeliveryInput, userId: number | null): number {
  checkDate(input.date);
  const lines = input.lines.filter((l) => l.qty > 0);
  for (const l of lines) {
    if (!Number.isInteger(l.qty)) throw new UserError('Quantities must be whole numbers.');
    if (l.price !== null && l.price < 0) throw new UserError('A price can’t be negative.');
  }
  const total = lines.reduce((sum, l) => sum + (l.price ?? 0), 0) + (input.other ?? 0);
  if (lines.length === 0 && !input.other) throw new UserError('Enter how much came of at least one item.');

  return tx(db, () => {
    const supplier = getSupplier(db, supplierId);
    const names = new Map(all<SupplierItem>(db, `SELECT kind, id, name, unit, stock_qty FROM (${ITEMS})`).map((i) => [`${i.kind}:${i.id}`, i]));
    const described = lines.map((l) => {
      const item = names.get(`${l.kind}:${l.id}`);
      if (!item) throw new UserError('An item in the delivery no longer exists.');
      return `${item.name} ${formatQty(l.qty, item.unit)}`;
    });
    if (input.other) described.push('other goods');
    const note = [described.join(', '), input.note.trim()].filter(Boolean).join(' · ');

    const billId = run(db, 'INSERT INTO supplier_bills (supplier_id, date, amount, note, created_by) VALUES (?, ?, ?, ?, ?)',
      supplierId, input.date, total, note, userId).id;
    for (const l of lines) {
      if (l.kind === 'ingredient') moveIngredient(db, l.id, 'receive', l.qty, supplier.name, l.price || null, billId);
      else moveStock(db, l.id, 'receive', l.qty, supplier.name, l.price || null, billId);
      addSupplierItem(db, supplierId, l.kind, l.id); // they bring it → keep it on their list
    }
    const paid = input.paidInFull ? total : input.paidNow;
    if (paid) paySupplier(db, supplierId, paid, input.paidFrom, 'Paid on delivery', input.date, userId);
    return billId;
  });
}

/**
 * Deletes a mistaken delivery: what it added to stock is taken back out
 * (recorded as a correction), and we no longer owe it. Returns the supplier id.
 */
export function removeDelivery(db: Db, billId: number): number {
  return tx(db, () => {
    const bill = one<{ supplier_id: number }>(db, 'SELECT supplier_id FROM supplier_bills WHERE id = ?', billId);
    if (!bill) throw new UserError('Not found.');
    for (const m of all<{ ingredient_id: number; qty_delta: number }>(db, 'SELECT ingredient_id, qty_delta FROM ingredient_moves WHERE bill_id = ?', billId)) {
      run(db, 'UPDATE ingredients SET stock_qty = stock_qty - ? WHERE id = ?', m.qty_delta, m.ingredient_id);
      run(db, "INSERT INTO ingredient_moves (ingredient_id, qty_delta, reason, note) VALUES (?, ?, 'adjust', 'Delivery deleted')", m.ingredient_id, -m.qty_delta);
    }
    for (const m of all<{ product_id: number; qty_delta: number }>(db, 'SELECT product_id, qty_delta FROM stock_moves WHERE bill_id = ?', billId)) {
      run(db, 'UPDATE products SET stock_qty = stock_qty - ? WHERE id = ?', m.qty_delta, m.product_id);
      run(db, "INSERT INTO stock_moves (product_id, qty_delta, reason, note) VALUES (?, ?, 'adjust', 'Delivery deleted')", m.product_id, -m.qty_delta);
    }
    run(db, 'UPDATE ingredient_moves SET bill_id = NULL WHERE bill_id = ?', billId);
    run(db, 'UPDATE stock_moves SET bill_id = NULL WHERE bill_id = ?', billId);
    run(db, 'DELETE FROM supplier_bills WHERE id = ?', billId);
    return bill.supplier_id;
  });
}

/** We paid the supplier (all or part of what we owe). Written down as an expense. */
export function paySupplier(db: Db, supplierId: number, amount: Qepik | null, paidFrom: string, note: string, date: string, userId: number | null): number {
  return tx(db, () => {
    getSupplier(db, supplierId);
    return addExpense(db, { date, amount, category: 'suppliers', paidFrom, supplierId, note }, userId);
  });
}

export interface SupplierEntry {
  kind: 'goods' | 'payment';
  id: number;
  date: string;
  amount: Qepik;
  note: string;
  paid_from: 'drawer' | 'cash' | 'bank' | null;
  by: string | null;
}

/** Goods and payments, newest first */
export function supplierHistory(db: Db, supplierId: number): SupplierEntry[] {
  return all<SupplierEntry>(db, `
    SELECT 'goods' AS kind, b.id, b.date, b.amount, b.note, NULL AS paid_from, u.name AS by, b.created_at
    FROM supplier_bills b LEFT JOIN users u ON u.id = b.created_by WHERE b.supplier_id = ?
    UNION ALL
    SELECT 'payment', e.id, e.date, e.amount, e.note, e.paid_from, u.name, e.created_at
    FROM expenses e LEFT JOIN users u ON u.id = e.created_by WHERE e.supplier_id = ?
    ORDER BY date DESC, created_at DESC`, supplierId, supplierId);
}
