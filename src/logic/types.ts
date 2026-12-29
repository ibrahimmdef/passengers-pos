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
  /** Area of a dine-in table (Floor, Terrace …), null for Takeaway / Staff */
  area_id: number | null;
}

/** For the tables screen: a table + a summary of its open order (null if free). */
export interface TableOverview extends Table {
  /** Area name of a dine-in table (Floor, Terrace …) */
  area_name: string | null;
  order_id: number | null;
  day_no: number | null;
  total: Qepik | null;
  created_at: string | null;
  item_count: number;
  /** Who the open order belongs to (opened it, or took it over at handover) */
  owner: string | null;
}

export interface Category {
  id: number;
  name: string;
  sort: number;
  /** 0 = hidden (removed, but it has history) */
  active: number;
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
  /** Guest chooses this many syrups (Lemonade: 2); 0 = nothing to choose */
  choose_count: number;
  /** … this much of each, ml */
  choose_qty: number;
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
  /** Who opened the order (or took it over at a shift handover) */
  user_id: number | null;
  /** Shift the order belongs to; open orders move to the next shift */
  shift_id: number | null;
  /** Who paid / cancelled / closed it as staff use */
  closed_by: number | null;
  created_at: string;
  paid_at: string | null;
  subtotal: Qepik;
  discount: Qepik;
  total: Qepik;
  payment_method: PaymentMethod | null;
  cash_received: Qepik | null;
  change_given: Qepik | null;
  /** Discount chosen at payment, in % (0 = none). `discount` is the amount in qepik. */
  discount_percent: number;
  /** Part of the total paid in cash / by card (both > 0 = "Cash + Card") */
  cash_amount: Qepik;
  card_amount: Qepik;
  /** Fixed ₼ discount the cashier typed (0 = none or a % discount) */
  discount_fixed: Qepik;
  /** Refund (ERP): when, how much was given back (of it in cash), why and by whom */
  refunded_at: string | null;
  refunded_amount: Qepik;
  refunded_cash: Qepik;
  refund_note: string | null;
  refunded_by: number | null;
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
  /** How many of this line the bar already got */
  sent_qty: number;
  /** How many of this line are a treat (free for the guest, "ikram") */
  treat_qty: number;
  /** What the guest chose: "Kiwi 25 ml + Mango 25 ml" (empty = nothing to choose) */
  choice: string;
}

export interface OrderWithItems extends Order {
  items: OrderItem[];
}
