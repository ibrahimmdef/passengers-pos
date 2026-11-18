// ─────────────────────────────────────────────────────────────
// SUPPLIERS: who we buy from and what we owe them
//
//   • "Goods taken" = we got goods but did not pay yet → we owe more.
//   • "Payment"     = we paid them (all or part) → an expense in the
//                     "Suppliers" category → we owe less.
//   • Owed = all goods taken − all payments. Below zero means we paid ahead.
// ─────────────────────────────────────────────────────────────
import { type Db, tx, one, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import { businessDate } from './money.ts';
import { addExpense } from './expenses.ts';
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

/** Goods taken without paying: we owe the supplier this much more. */
export function addGoods(db: Db, supplierId: number, amount: Qepik | null, note: string, date: string, userId: number | null): number {
  if (amount === null || !Number.isInteger(amount) || amount <= 0) throw new UserError('Enter the amount, for example 150.00.');
  checkDate(date);
  getSupplier(db, supplierId);
  return run(db, 'INSERT INTO supplier_bills (supplier_id, date, amount, note, created_by) VALUES (?, ?, ?, ?, ?)',
    supplierId, date, amount, note.trim(), userId).id;
}

/** We paid the supplier (all or part of what we owe). Written down as an expense. */
export function paySupplier(db: Db, supplierId: number, amount: Qepik | null, paidFrom: string, note: string, date: string, userId: number | null): number {
  return tx(db, () => {
    getSupplier(db, supplierId);
    return addExpense(db, { date, amount, category: 'suppliers', paidFrom, supplierId, note }, userId);
  });
}

export function removeGoods(db: Db, billId: number): number {
  const bill = one<{ supplier_id: number }>(db, 'SELECT supplier_id FROM supplier_bills WHERE id = ?', billId);
  if (!bill) throw new UserError('Not found.');
  run(db, 'DELETE FROM supplier_bills WHERE id = ?', billId);
  return bill.supplier_id;
}

export interface SupplierEntry {
  kind: 'goods' | 'payment';
  id: number;
  date: string;
  amount: Qepik;
  note: string;
  paid_from: 'drawer' | 'other' | null;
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
