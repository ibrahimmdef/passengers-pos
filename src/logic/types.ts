// ─────────────────────────────────────────────────────────────
// TYPES: the "shape" of the main things in the app.
// Mirrors the columns of each database table.
// ─────────────────────────────────────────────────────────────

/** Money is always whole qepik: 4.50 ₼ = 450. No fractions, so no rounding errors. */
export type Qepik = number;

/** dine_in = floor table, takeaway, staff = staff use (not paid, stock only) */
export type TableKind = 'dine_in' | 'takeaway' | 'staff';

export interface Table {
  id: number;
  name: string;
  kind: TableKind;
  sort: number;
  active: number;
}

/** For the tables screen: a table + a summary of its open order (null if free). */
export interface TableOverview extends Table {
  order_id: number | null;
  day_no: number | null;
  total: Qepik | null;
  created_at: string | null;
  item_count: number;
}

export interface Category {
  id: number;
  name: string;
  sort: number;
}

export interface Product {
  id: number;
  category_id: number;
  name: string;
  sku: string | null;
  price: Qepik;
  active: number;
  /** 1 = counted by the piece (e.g. desserts), 0 = not counted */
  track_stock: number;
  stock_qty: number;
  /** Average purchase cost of one piece (counted items only), qepik */
  unit_cost: Qepik;
  image: string | null;
  sort: number;
}

/** open = on the table, paid, staff = staff use, void = cancelled */
export type OrderStatus = 'open' | 'paid' | 'staff' | 'void';
export type PaymentMethod = 'cash' | 'card';

export interface Order {
  id: number;
  table_id: number;
  business_date: string;
  /** Daily order number: #001, #002 ... */
  day_no: number;
  status: OrderStatus;
  user_id: number | null;
  created_at: string;
  paid_at: string | null;
  subtotal: Qepik;
  discount: Qepik;
  total: Qepik;
  payment_method: PaymentMethod | null;
  cash_received: Qepik | null;
  change_given: Qepik | null;
}

export interface OrderItem {
  id: number;
  order_id: number;
  product_id: number;
  name: string;
  unit_price: Qepik;
  qty: number;
  line_total: Qepik;
  /** Cost of one unit, frozen when the order closed (null while open) */
  unit_cost: Qepik | null;
}

export interface OrderWithItems extends Order {
  items: OrderItem[];
}
