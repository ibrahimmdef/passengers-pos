// ─────────────────────────────────────────────────────────────
// HESABATLAR
//
// ƏSAS QAYDA: gəlir, satış, mənfəət YALNIZ status = 'paid' sifarişlərdən hesablanır.
// status = 'staff' heç vaxt pula aid göstəriciyə daxil edilmir —
// yalnız stoku azaldır və aşağıdakı "Staff use" hesabatında görünür.
// ─────────────────────────────────────────────────────────────
import { type Db, one, all } from '../database/db.ts';
import { businessDate } from './money.ts';
import type { Qepik } from './types.ts';

/** Bu ay: "2026-11" */
export function currentMonth(): string {
  return businessDate().slice(0, 7);
}

/** Ay irəli/geri: ("2026-01", -1) → "2025-12" */
export function shiftMonth(month: string, delta: number): string {
  const [year = 0, mon = 1] = month.split('-').map(Number);
  const d = new Date(Date.UTC(year, mon - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export interface StaffUsageRow {
  product_id: number;
  name: string;
  category: string;
  qty: number;
  /** Menyu qiymətinə görə dəyər — yalnız məlumat üçün, xərc və ya gəlir deyil */
  menu_value: Qepik;
}

export interface StaffUsage {
  month: string;
  products: StaffUsageRow[];
  totals: { orders: number; qty: number; menu_value: Qepik; days: number };
}

/** Ay ərzində işçilərin istifadə etdiyi məhsullar. */
export function staffUsage(db: Db, month: string): StaffUsage {
  const products = all<StaffUsageRow>(db, `
    SELECT oi.product_id, oi.name, c.name AS category,
      sum(oi.qty) AS qty, sum(oi.qty * oi.unit_price) AS menu_value
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    JOIN products p ON p.id = oi.product_id
    JOIN categories c ON c.id = p.category_id
    WHERE o.status = 'staff' AND substr(o.paid_at, 1, 7) = ?
    GROUP BY oi.product_id
    ORDER BY qty DESC, oi.name`, month);

  const totals = one<StaffUsage['totals']>(db, `
    SELECT count(DISTINCT o.id) AS orders,
      coalesce(sum(oi.qty), 0) AS qty,
      coalesce(sum(oi.qty * oi.unit_price), 0) AS menu_value,
      count(DISTINCT substr(o.paid_at, 1, 10)) AS days
    FROM orders o JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status = 'staff' AND substr(o.paid_at, 1, 7) = ?`, month)!;

  return { month, products, totals };
}
