// ─────────────────────────────────────────────────────────────
// EKRAN: MASANIN SİFARİŞİ  (ünvan: /kassa/tables/3)
//
//   Solda  → kateqoriyalar + məhsul kartları (catalog)
//   Sağda  → sifariş paneli: məhsullar, +/−, cəm, Pay düyməsi
//   Staff masasında Pay əvəzinə "Record staff use" (narıncı).
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import { page, navbar } from './layout.ts';
import { azn, orderNo, since } from '../logic/money.ts';
import type { Table, Category, Product, OrderWithItems } from '../logic/types.ts';

interface OrderScreenData {
  table: Table;
  categories: Category[];
  categoryId: number;
  products: Product[];
  order: OrderWithItems | null;
}

export function orderScreen(data: OrderScreenData): SafeHtml {
  return page({
    title: data.table.name,
    theme: 'dark',
    body: html`
<div class="kassa no-blur">
  ${navbar(data.table.name, { href: '/kassa', label: 'Tables' })}
  <main class="kassa__scroll">${catalog(data)}</main>
  ${orderPanel(data.table, data.order)}
</div>`,
  });
}

// ── Sol tərəf: məhsullar ──────────────────────────────────────

/** Sifariş dəyişəndə (order-changed) özünü yeniləyir ki, kartdakı say nişanı düzgün olsun. */
export function catalog({ table, categories, categoryId, products, order }: OrderScreenData): SafeHtml {
  const base = `/kassa/tables/${table.id}`;
  const qtyInOrder = new Map((order?.items ?? []).map((i) => [i.product_id, i.qty]));

  return html`
<section id="catalog" class="kassa__catalog-inner"
  hx-get="${base}/catalog?cat=${categoryId}" hx-trigger="order-changed from:body" hx-swap="outerHTML">

  <div class="p-seg kassa__cats" role="tablist" aria-label="Categories">
    ${categories.map((c) => html`
      <button role="tab" aria-selected="${c.id === categoryId}"
        hx-get="${base}/catalog?cat=${c.id}" hx-target="#catalog" hx-swap="outerHTML">${c.name}</button>`)}
  </div>

  <div class="p-grid">
    ${products.map((p) => productTile(base, p, qtyInOrder.get(p.id) ?? 0))}
  </div>
</section>`;
}

function productTile(base: string, p: Product, qty: number): SafeHtml {
  const soldOut = p.track_stock === 1 && p.stock_qty <= 0;
  const stockText = soldOut ? 'Sold out' : `${p.stock_qty} left`;
  return html`
  <button class="p-tile" aria-pressed="${qty > 0}" ${soldOut ? 'disabled' : ''}
    hx-post="${base}/items" hx-vals='{"product_id": ${p.id}}' hx-target="#order" hx-swap="outerHTML">
    <span class="p-tile__name">${p.name}</span>
    <span class="p-tile__meta">
      <span class="p-tile__price num">${azn(p.price)}</span>
      ${p.track_stock ? html`<span class="p-tile__stock num ${p.stock_qty <= 3 ? 'is-low' : ''}">${stockText}</span>` : ''}
    </span>
    <span class="p-tile__qty num">${qty}</span>
  </button>`;
}

// ── Sağ tərəf: sifariş paneli ─────────────────────────────────

export function orderPanel(table: Table, order: OrderWithItems | null): SafeHtml {
  const base = `/kassa/tables/${table.id}`;
  const items = order?.items ?? [];
  const isEmpty = items.length === 0;
  const isStaff = table.kind === 'staff';

  const subtitle = order ? `Order ${orderNo(order.day_no)} · opened ${since(order.created_at)} ago` : 'No open order';

  return html`
<aside id="order" class="p-order">
  <div class="p-order__head">
    <div class="p-order__title">
      <h1 class="t-title1">${table.name}</h1>
      <span class="t-footnote t-secondary num">${subtitle}</span>
    </div>
    ${!isEmpty ? html`<button class="p-btn p-btn--plain p-btn--danger-text" data-confirm="void">Cancel order</button>` : ''}
  </div>

  ${isStaff ? html`
  <p class="p-order__note t-footnote">Not paid and not counted as sales. Items are only taken from stock.
    <a href="/reports/staff">Monthly staff use ›</a></p>` : ''}

  ${isEmpty
    ? html`
  <div class="p-order__empty">
    <p class="t-headline">No items yet</p>
    <p class="t-subhead t-secondary">Tap a product on the left to add it to ${table.name}.</p>
  </div>`
    : html`
  <ul class="p-list p-order__lines">
    ${items.map((item) => html`
    <li class="p-row">
      <div class="p-row__main">
        <span class="t-headline">${item.name}</span>
        <span class="t-footnote t-secondary num">${azn(item.unit_price)}</span>
      </div>
      <div class="p-stepper">
        <button aria-label="Remove one ${item.name}" hx-post="/kassa/items/${item.id}/dec" hx-target="#order" hx-swap="outerHTML">−</button>
        <span class="num">${item.qty}</span>
        <button aria-label="Add one ${item.name}" hx-post="/kassa/items/${item.id}/inc" hx-target="#order" hx-swap="outerHTML">+</button>
      </div>
      <span class="p-row__end num">${azn(item.line_total)}</span>
    </li>`)}
  </ul>`}

  <div class="p-order__foot">
    ${order?.discount ? html`
    <div class="p-order__row t-subhead t-secondary"><span>Subtotal</span><span class="num">${azn(order.subtotal)}</span></div>
    <div class="p-order__row t-subhead t-secondary"><span>Discount</span><span class="num">${azn(-order.discount)}</span></div>` : ''}

    <div class="p-order__total">
      <span class="t-headline t-secondary">${isStaff ? 'Menu value' : 'Total'}</span>
      <span class="p-order__amount num">${azn(order?.total ?? 0)}</span>
    </div>

    ${isStaff
      ? html`<button class="p-btn p-btn--staff p-btn--lg p-btn--block" ${isEmpty ? 'disabled' : ''}
          hx-post="${base}/staff">Record staff use</button>`
      : html`<button class="p-btn p-btn--filled p-btn--lg p-btn--block" ${isEmpty ? 'disabled' : ''}
          hx-get="${base}/pay" hx-target="#sheet-root">Pay</button>`}
  </div>

  ${cancelConfirm(table, order)}
</aside>`;
}

/** "Cancel order" basılanda açılan təsdiq pəncərəsi (kassa.js göstərir). */
function cancelConfirm(table: Table, order: OrderWithItems | null): SafeHtml {
  return html`
  <template id="confirm-void">
    <div class="p-sheet-backdrop" data-close></div>
    <div class="p-sheet p-action-sheet" role="dialog" aria-modal="true" aria-label="Cancel order">
      <p class="t-footnote t-secondary">Cancel ${order ? orderNo(order.day_no) : 'this order'} on ${table.name}? This can’t be undone.</p>
      <button class="p-btn p-btn--plain p-btn--danger-text p-btn--lg p-btn--block" hx-post="/kassa/tables/${table.id}/void">Cancel order</button>
      <button class="p-btn p-btn--tinted p-btn--lg p-btn--block" data-close>Keep order</button>
    </div>
  </template>`;
}
