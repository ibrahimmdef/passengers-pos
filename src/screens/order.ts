// ─────────────────────────────────────────────────────────────
// SCREEN: ORDER ON A TABLE  (address: /pos/tables/3)
//
//   Left   → categories + product tiles (catalog); "Syrup: Vanilla", "Syrup: Caramel" … are one
//            "Syrup" tile that opens a window to choose the kind (kindSheet);
//            "Lemonade" opens a window to choose its syrups (chooseSheet)
//   Right  → order panel: lines, +/−, total, Pay button
//   On the Staff table, "Record staff use" (orange) replaces Pay.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import { page, navbar, type PosContext } from './layout.ts';
import { azn, orderNo, since } from '../logic/money.ts';
import type { Table, Category, Product, OrderWithItems } from '../logic/types.ts';
import { unsentCount } from '../logic/orders.ts';
import { menuTiles, splitKind } from '../logic/catalog.ts';
import type { Choice } from '../logic/choices.ts';

interface OrderScreenData {
  table: Table;
  /** Bar tickets are on (ERP → Settings) — show "Send to bar" */
  barTickets: boolean;
  categories: Category[];
  categoryId: number;
  products: Product[];
  order: OrderWithItems | null;
}

export function orderScreen(data: OrderScreenData, ctx: PosContext): SafeHtml {
  return page({
    title: data.table.name,
    theme: 'dark',
    idleLock: true,
    body: html`
<div class="pos no-blur">
  ${navbar(data.table.name, ctx, { href: '/pos', label: 'Tables' })}
  <main class="pos__scroll">${catalog(data)}</main>
  ${orderPanel(data.table, data.order, data.barTickets)}
</div>`,
  });
}

/** How many of each product are on the order (a Lemonade can have several lines). */
function qtyByProduct(order: OrderWithItems | null): Map<number, number> {
  const qty = new Map<number, number>();
  for (const i of order?.items ?? []) qty.set(i.product_id, (qty.get(i.product_id) ?? 0) + i.qty);
  return qty;
}

/** What tapping a product does: straight onto the order, or first the window to choose its syrups. */
const tapAttrs = (base: string, p: Product, inSheet: boolean) => (p.choose_count > 0
  ? html`aria-haspopup="dialog" hx-get="${base}/choose/${p.id}" hx-target="#sheet-root" hx-swap="innerHTML"`
  : html`hx-post="${base}/items" hx-vals='{"product_id": ${p.id}${inSheet ? ', "sheet": 1' : ''}}' hx-target="#order" hx-swap="outerHTML"`);

// ── Left side: products ───────────────────────────────────────

/** Refreshes on order-changed so the quantity badges on tiles stay correct. */
export function catalog({ table, categories, categoryId, products, order }: OrderScreenData): SafeHtml {
  const base = `/pos/tables/${table.id}`;
  const qtyInOrder = qtyByProduct(order);

  return html`
<section id="catalog" class="pos__catalog-inner"
  hx-get="${base}/catalog?cat=${categoryId}" hx-trigger="order-changed from:body" hx-swap="outerHTML">

  <div class="p-seg pos__cats" role="tablist" aria-label="Categories">
    ${categories.map((c) => html`
      <button role="tab" aria-selected="${c.id === categoryId}"
        hx-get="${base}/catalog?cat=${c.id}" hx-target="#catalog" hx-swap="outerHTML">${c.name}</button>`)}
  </div>

  <div class="p-grid">
    ${menuTiles(products).map((t) => 'product' in t
      ? productTile(base, t.product, qtyInOrder.get(t.product.id) ?? 0)
      : groupTile(base, categoryId, t.group, t.products, t.products.reduce((sum, p) => sum + (qtyInOrder.get(p.id) ?? 0), 0)))}
  </div>
</section>`;
}

/** One tile for all kinds of something ("Syrup · 21 kinds"): opens the window to choose. */
function groupTile(base: string, categoryId: number, group: string, products: Product[], qty: number): SafeHtml {
  const prices = products.map((p) => p.price);
  const low = Math.min(...prices);
  return html`
  <button class="p-tile" aria-pressed="${qty > 0}" aria-haspopup="dialog"
    hx-get="${base}/kinds?cat=${categoryId}&group=${encodeURIComponent(group)}" hx-target="#sheet-root" hx-swap="innerHTML">
    <span class="p-tile__name">${group}</span>
    <span class="p-tile__meta">
      <span class="p-tile__price num">${low === Math.max(...prices) ? '' : 'from '}${azn(low)}</span>
      <span class="p-tile__stock num">${products.length} kinds ›</span>
    </span>
    <span class="p-tile__qty num">${qty}</span>
  </button>`;
}

/** Window "Which syrup?": tapping a kind adds it to the order and closes the window. */
export function kindSheet(table: Table, group: string, products: Product[], order: OrderWithItems | null): SafeHtml {
  const qtyInOrder = qtyByProduct(order);
  const samePrice = products.every((p) => p.price === products[0]!.price);
  return html`
<div class="p-sheet-backdrop" data-close></div>
<div class="p-sheet p-sheet--wide" role="dialog" aria-modal="true" aria-label="Choose: ${group}">
  <div class="p-pay__head">
    <h2 class="t-title2">${group}${samePrice ? html` <span class="t-secondary num">${azn(products[0]!.price)}</span>` : ''}</h2>
    <button type="button" class="p-btn p-btn--plain" data-close>Close</button>
  </div>
  <div class="p-grid p-grid--kinds">
    ${products.map((p) => {
      const qty = qtyInOrder.get(p.id) ?? 0;
      const soldOut = p.track_stock === 1 && p.stock_qty <= 0;
      return html`
    <button class="p-tile" aria-pressed="${qty > 0}" ${soldOut ? 'disabled' : ''}
      ${tapAttrs(`/pos/tables/${table.id}`, p, true)}>
      <span class="p-tile__name">${splitKind(p.name)?.kind ?? p.name}</span>
      ${samePrice ? '' : html`<span class="p-tile__price num">${azn(p.price)}</span>`}
      <span class="p-tile__qty num">${qty}</span>
    </button>`;
    })}
  </div>
</div>`;
}

/**
 * Window "Lemonade": the guest's syrups. Tap to choose (the same one twice = double),
 * tap a place on top to empty it. pos.js → initChoose() fills the places; the server checks again.
 */
export function chooseSheet(table: Table, p: Product, choices: Choice[]): SafeHtml {
  const places = Array.from({ length: p.choose_count }, (_, i) => i);
  return html`
<div class="p-sheet-backdrop" data-close></div>
<form class="p-sheet p-sheet--wide" role="dialog" aria-modal="true" aria-label="Choose: ${p.name}" data-choose="${p.choose_count}"
  hx-post="/pos/tables/${table.id}/items" hx-target="#order" hx-swap="outerHTML">
  <input type="hidden" name="product_id" value="${p.id}">
  <input type="hidden" name="sheet" value="1">
  <input type="hidden" name="choices" value="">
  <div class="p-pay__head">
    <h2 class="t-title2">${p.name} <span class="t-secondary num">${azn(p.price)}</span></h2>
    <button type="button" class="p-btn p-btn--plain" data-close>Close</button>
  </div>
  <div class="p-places">
    ${places.map((i) => html`
    <button type="button" class="p-place" data-place="${i}">
      <span class="t-footnote t-secondary num">${p.choose_count > 1 ? `Syrup ${i + 1}` : 'Syrup'} · ${p.choose_qty} ml</span>
      <span class="t-headline" data-place-name>—</span>
    </button>`)}
  </div>
  <div class="p-grid p-grid--kinds">
    ${choices.map((c) => html`
    <button type="button" class="p-tile" aria-pressed="false" data-pick="${c.id}" data-name="${c.name}">
      <span class="p-tile__name">${c.name}</span>
      ${c.stock_qty < p.choose_qty ? html`<span class="p-tile__stock is-low">Running out</span>` : ''}
      <span class="p-tile__qty num">0</span>
    </button>`)}
  </div>
  <button class="p-btn p-btn--filled p-btn--lg p-btn--block" data-submit disabled>Add to order</button>
</form>`;
}

function productTile(base: string, p: Product, qty: number): SafeHtml {
  const soldOut = p.track_stock === 1 && p.stock_qty <= 0;
  const stockText = soldOut ? 'Sold out' : `${p.stock_qty} left`;
  return html`
  <button class="p-tile" aria-pressed="${qty > 0}" ${soldOut ? 'disabled' : ''}
    ${tapAttrs(base, p, false)}>
    <span class="p-tile__name">${p.name}</span>
    <span class="p-tile__meta">
      <span class="p-tile__price num">${azn(p.price)}</span>
      ${p.choose_count ? html`<span class="p-tile__stock">Choose ${p.choose_count} ›</span>` : ''}
      ${p.track_stock ? html`<span class="p-tile__stock num ${p.stock_qty <= 3 ? 'is-low' : ''}">${stockText}</span>` : ''}
    </span>
    <span class="p-tile__qty num">${qty}</span>
  </button>`;
}

// ── Right side: order panel ───────────────────────────────────

/** oob = sent along with another answer (e.g. the Treat tab) to refresh the panel too */
export function orderPanel(table: Table, order: OrderWithItems | null, barTickets = false, oob = false): SafeHtml {
  const unsent = barTickets ? unsentCount(order) : 0;
  const base = `/pos/tables/${table.id}`;
  const items = order?.items ?? [];
  const isEmpty = items.length === 0;
  const isStaff = table.kind === 'staff';

  const subtitle = order ? `Order ${orderNo(order.day_no)} · opened ${since(order.created_at)} ago` : 'No open order';

  return html`
<aside id="order" class="p-order" ${oob ? html`hx-swap-oob="outerHTML"` : ''}>
  <div class="p-order__head">
    <div class="p-order__title">
      <h1 class="t-title1">${table.name}</h1>
      <span class="t-footnote t-secondary num">${subtitle}</span>
    </div>
    ${!isEmpty ? html`<button class="p-btn p-btn--plain p-btn--danger-text" data-confirm="void">Cancel order</button>` : ''}
  </div>

  ${isStaff ? html`
  <p class="p-order__note t-footnote">Not paid and not counted as sales. Items are only taken from stock.
    <a href="/admin/staff">Monthly staff use ›</a></p>` : ''}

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
        ${item.choice ? html`<span class="t-footnote">${item.choice}</span>` : ''}
        <span class="t-footnote t-secondary num">${azn(item.unit_price)}${barTickets && item.qty > item.sent_qty
          ? html` · <span class="p-new">${item.qty - item.sent_qty} new</span>` : ''}${item.treat_qty
          ? html` · <span class="p-badge p-badge--accent">${item.treat_qty} treat</span>` : ''}</span>
      </div>
      <div class="p-stepper">
        <button aria-label="Remove one ${item.name}" hx-post="/pos/items/${item.id}/dec" hx-target="#order" hx-swap="outerHTML">−</button>
        <span class="num">${item.qty}</span>
        <button aria-label="Add one ${item.name}" hx-post="/pos/items/${item.id}/inc" hx-target="#order" hx-swap="outerHTML">+</button>
      </div>
      <span class="p-row__end num">${azn(item.line_total)}</span>
    </li>`)}
  </ul>`}

  <div class="p-order__foot">
    ${order?.discount ? html`
    <div class="p-order__row t-subhead t-secondary"><span>Subtotal</span><span class="num">${azn(order.subtotal)}</span></div>
    <div class="p-order__row t-subhead p-delta--minus"><span>Discount${order.discount_percent ? ` ${order.discount_percent}%` : ''}</span><span class="num">${azn(-order.discount)}</span></div>` : ''}

    <div class="p-order__total">
      <span class="t-headline t-secondary">${isStaff ? 'Menu value' : 'Total'}</span>
      <span class="p-order__amount num">${azn(order?.total ?? 0)}</span>
    </div>

    ${unsent > 0 ? html`
    <button class="p-btn p-btn--tinted p-btn--lg p-btn--block" hx-post="${base}/send" hx-target="#order" hx-swap="outerHTML">
      Send to bar · ${unsent} new</button>` : ''}
    ${isStaff
      ? html`<button class="p-btn p-btn--staff p-btn--lg p-btn--block" ${isEmpty ? 'disabled' : ''}
          hx-post="${base}/staff">Record staff use</button>`
      : html`
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--s2)">
          <button class="p-btn p-btn--tinted p-btn--block" ${isEmpty ? 'disabled' : ''}
            hx-get="${base}/discount" hx-target="#sheet-root">Discount · Treat${order?.discount || items.some((i) => i.treat_qty) ? ' ✓' : ''}</button>
          <button class="p-btn p-btn--tinted p-btn--block" ${isEmpty ? 'disabled' : ''}
            hx-post="${base}/bill" hx-swap="none">Print bill</button>
        </div>
        <button class="p-btn p-btn--filled p-btn--lg p-btn--block" ${isEmpty ? 'disabled' : ''}
          hx-get="${base}/pay" hx-target="#sheet-root">Pay</button>`}
  </div>

  ${cancelConfirm(table, order)}
</aside>`;
}

/** Confirmation sheet for "Cancel order" (shown by pos.js). */
function cancelConfirm(table: Table, order: OrderWithItems | null): SafeHtml {
  return html`
  <template id="confirm-void">
    <div class="p-sheet-backdrop" data-close></div>
    <div class="p-sheet p-action-sheet" role="dialog" aria-modal="true" aria-label="Cancel order">
      <p class="t-footnote t-secondary">Cancel ${order ? orderNo(order.day_no) : 'this order'} on ${table.name}? This can’t be undone.</p>
      ${order?.items.some((i) => i.sent_qty > 0) ? html`
      <p class="t-subhead">Some items were sent to the bar. Were they already made?</p>
      <button class="p-btn p-btn--plain p-btn--danger-text p-btn--lg p-btn--block" hx-post="/pos/tables/${table.id}/void" hx-vals='{"made":"1"}'>Cancel · they were made (waste)</button>
      <button class="p-btn p-btn--plain p-btn--danger-text p-btn--lg p-btn--block" hx-post="/pos/tables/${table.id}/void">Cancel · nothing was made</button>` : html`
      <button class="p-btn p-btn--plain p-btn--danger-text p-btn--lg p-btn--block" hx-post="/pos/tables/${table.id}/void">Cancel order</button>`}
      <button class="p-btn p-btn--tinted p-btn--lg p-btn--block" data-close>Keep order</button>
    </div>
  </template>`;
}
