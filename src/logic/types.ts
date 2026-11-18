// ─────────────────────────────────────────────────────────────
// TİPLƏR: proqramdakı əsas şeylərin "forması".
// Bazadakı hər cədvəlin sütunları burada yazılıb.
// ─────────────────────────────────────────────────────────────

/** Pul həmişə qəpiklə tam ədəd: 4.50 ₼ = 450. Kəsr ədəd yoxdur, yuvarlaqlaşdırma səhvi olmur. */
export type Qepik = number;

/** dine_in = zal masası, takeaway = özü ilə, staff = işçilər (ödənişsiz, yalnız stok) */
export type TableKind = 'dine_in' | 'takeaway' | 'staff';

export interface Table {
  id: number;
  name: string;
  kind: TableKind;
  sort: number;
  active: number;
}

/** Masalar ekranı üçün: masa + üstündəki açıq sifarişin qısa məlumatı (boşdursa null). */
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
  /** 1 = ədədlə sayılır (desert kimi), 0 = sayılmır */
  track_stock: number;
  stock_qty: number;
  image: string | null;
  sort: number;
}

/** open = masada açıq, paid = ödənib, staff = işçi istifadəsi, void = ləğv edilib */
export type OrderStatus = 'open' | 'paid' | 'staff' | 'void';
export type PaymentMethod = 'cash' | 'card';

export interface Order {
  id: number;
  table_id: number;
  business_date: string;
  /** Gündəlik sifariş nömrəsi: #001, #002 ... */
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
}

export interface OrderWithItems extends Order {
  items: OrderItem[];
}
