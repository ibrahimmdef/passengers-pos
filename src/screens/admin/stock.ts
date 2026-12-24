// ─────────────────────────────────────────────────────────────
// ERP SCREENS: COUNTED ITEMS  (products sold by the piece: desserts, Coca-Cola …)
//   /admin/stock        list: name, price, cost, who brings it, how many are left
//                       + "New counted item"
//   /admin/stock/new    new counted item: name, category, price, cost, in stock now, supplier
//   /admin/stock/:id    one item: Count (how many are there now) · Waste · details · history
// Deliveries come in on Suppliers → the supplier → New order.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, emptyState, searchBox, searchNone, statCard, removeButton, type Flash } from './layout.ts';
import { orderNo, azn } from '../../logic/money.ts';
import { LOW_STOCK, type StockItem, type StockMove } from '../../logic/stock.ts';
import type { Category, Product } from '../../logic/types.ts';
import { moveValueLabel } from './ingredients.ts';

const REASON_LABEL: Record<StockMove['reason'], string> = {
  sale: 'Sale',
  staff: 'Staff use',
  purchase: 'Received',
  waste: 'Waste',
  adjust: 'Count',
};

interface Option { id: number; name: string }

const money2 = (q: number) => (q ? (q / 100).toFixed(2) : '');

/** "0" red, "2" orange (low), "12" plain */
function qtyBadge(qty: number): SafeHtml {
  if (qty <= 0) return html`<span class="p-badge p-badge--danger num">${qty}</span>`;
  if (qty <= LOW_STOCK) return html`<span class="p-badge p-badge--wait num">${qty}</span>`;
  return html`<span class="num">${qty}</span>`;
}

export function stockScreen(items: StockItem[], history: StockMove[], flash: Flash | null): SafeHtml {
  return adminPage({
    title: 'Counted items',
    section: 'stock',
    subtitle: 'Sold by the piece, like desserts and bottled drinks. Drinks made from a recipe use ingredients.',
    actions: html`<div class="p-tools">${searchBox('Search items or suppliers', items.length)}<a class="p-btn p-btn--filled" href="/admin/stock/new">New counted item</a></div>`,
    flash,
    body: html`
    ${items.length === 0
      ? emptyState('No counted items yet', 'Add desserts, bottled drinks … with “New counted item”.')
      : html`
    <div class="p-table-wrap" data-find-group>
      <table class="p-table">
        <thead><tr><th>Item</th><th>Brought by</th><th class="r">Price</th><th class="r">Cost</th><th class="r">In stock</th></tr></thead>
        <tbody>
          ${items.map((p) => html`
          <tr class="${p.active ? '' : 'is-muted'}" data-find="${p.name} ${p.sku ?? ''} ${p.category} ${p.suppliers ?? ''}">
            <td>
              <a class="t-headline p-link" href="/admin/stock/${p.id}">${p.name}</a>${p.active ? '' : html` <span class="p-badge">Hidden</span>`}
              <div class="t-footnote t-secondary">${p.category}${p.sku ? ` · ${p.sku}` : ''}</div>
            </td>
            <td class="t-secondary">${p.suppliers ?? '—'}</td>
            <td class="r num">${azn(p.price)}</td>
            <td class="r num t-secondary">${p.unit_cost ? azn(p.unit_cost) : '—'}</td>
            <td class="r">${qtyBadge(p.stock_qty)}</td>
          </tr>`)}
        </tbody>
      </table>
    </div>
    ${searchNone}
    <p class="t-footnote t-secondary">Open an item to count it, write off waste or change it. Deliveries are entered on <a class="p-link" href="/admin/suppliers">Suppliers</a>.</p>`}

    <section class="p-section">
      <h2>History</h2>
      ${historyTable(history, true)}
    </section>`,
  });
}

/** New counted item (`chosen` = suppliers already ticked, when it is opened from a supplier's page) */
export function countedNewScreen(categories: Category[], suppliers: Option[], chosen: number[], flash: Flash | null): SafeHtml {
  return adminPage({
    title: 'New counted item',
    section: 'stock',
    subtitle: 'Something sold by the piece. It shows on the POS in its category.',
    actions: html`<a class="p-btn p-btn--plain" href="/admin/stock">‹ Counted items</a>`,
    flash,
    body: html`
    <form class="p-form" method="post" action="/admin/stock">
      ${detailsFields(null, categories, suppliers, chosen)}
      <div class="p-field">
        <label for="start_qty">In stock now</label>
        <input class="p-input num" id="start_qty" name="start_qty" inputmode="numeric" placeholder="0">
        <span class="p-field__hint">How many you have right now. Later deliveries add to it.</span>
      </div>
      <div class="p-form__actions">
        <a class="p-btn p-btn--plain" href="/admin/stock">Cancel</a>
        <button class="p-btn p-btn--filled">Add item</button>
      </div>
    </form>`,
  });
}

/** One counted item: Count · Waste · details · its history */
export function countedItemScreen(
  p: Product, categories: Category[], suppliers: Option[], chosen: number[], history: StockMove[], flash: Flash | null,
): SafeHtml {
  return adminPage({
    title: p.name,
    section: 'stock',
    subtitle: `Counted item${p.sku ? ` · ${p.sku}` : ''}${p.active ? '' : ' · hidden from the POS'}`,
    actions: html`<a class="p-btn p-btn--plain" href="/admin/stock">‹ Counted items</a>`,
    flash,
    body: html`
    <div class="p-stats">
      <div class="p-stat">
        <span class="t-footnote t-secondary">In stock</span>
        <span class="p-stat__value num ${p.stock_qty <= 0 ? 'p-delta--minus' : ''}">${p.stock_qty}</span>
        <span class="t-footnote t-secondary">${p.stock_qty <= LOW_STOCK ? 'Low — order more' : 'pieces'}</span>
      </div>
      ${statCard('Price', azn(p.price), 'On the POS')}
      ${statCard('Cost', p.unit_cost ? azn(p.unit_cost) : '—', p.unit_cost ? `profit ${azn(p.price - p.unit_cost)} a piece` : 'Set by the first delivery')}
    </div>

    <div class="p-two-col">
      <form class="p-form" method="post" action="/admin/stock/${p.id}">
        <input type="hidden" name="action" value="count">
        <h2 class="t-title3" style="margin:0">Count</h2>
        <div class="p-field">
          <label for="count_qty">How many are there now?</label>
          <input class="p-input num" id="count_qty" name="qty" inputmode="numeric" placeholder="${p.stock_qty}" required>
          <span class="p-field__hint">The difference is shown in money (Lost / Extra).</span>
        </div>
        <div class="p-form__actions"><button class="p-btn p-btn--tinted">Save count</button></div>
      </form>

      <form class="p-form" method="post" action="/admin/stock/${p.id}">
        <input type="hidden" name="action" value="waste">
        <h2 class="t-title3" style="margin:0">Waste</h2>
        <div class="p-form__row">
          <div class="p-field">
            <label for="waste_qty">How many?</label>
            <input class="p-input num" id="waste_qty" name="qty" inputmode="numeric" placeholder="1" required>
          </div>
          <div class="p-field">
            <label for="waste_note">Why</label>
            <input class="p-input" id="waste_note" name="note" placeholder="e.g. Expired" maxlength="120">
          </div>
        </div>
        <div class="p-form__actions"><button class="p-btn p-btn--tinted">Write off</button></div>
      </form>
    </div>

    <section class="p-section">
      <h2>Details</h2>
      <form class="p-form" method="post" action="/admin/stock/${p.id}/details">
        ${detailsFields(p, categories, suppliers, chosen)}
        <label class="p-check">
          <span><span class="t-body">On the menu</span><br><span class="p-field__hint">Turn off to hide it from the POS.</span></span>
          <input class="p-switch" type="checkbox" name="active" ${p.active ? 'checked' : ''}>
        </label>
        <div class="p-form__actions"><button class="p-btn p-btn--filled">Save changes</button></div>
      </form>
      ${removeButton(`/admin/products/${p.id}/remove`, p.name)}
    </section>

    <section class="p-section">
      <h2>History</h2>
      ${historyTable(history, false)}
    </section>`,
  });
}

/** Name · category · price · cost · who brings it (new and edit forms) */
function detailsFields(p: Product | null, categories: Category[], suppliers: Option[], chosen: number[]): SafeHtml {
  return html`
  <div class="p-field">
    <label for="name">Name</label>
    <input class="p-input" id="name" name="name" value="${p?.name ?? ''}" placeholder="e.g. Brownie" required>
  </div>
  <div class="p-form__row">
    <div class="p-field">
      <label for="category_id">Category</label>
      <select class="p-select" id="category_id" name="category_id">
        ${categories.filter((c) => c.active || c.id === p?.category_id).map((c) => html`<option value="${c.id}" ${c.id === p?.category_id ? 'selected' : ''}>${c.name}</option>`)}
      </select>
    </div>
    <div class="p-field">
      <label for="price">Price (₼)</label>
      <input class="p-input num" id="price" name="price" value="${p ? money2(p.price) : ''}" inputmode="decimal" placeholder="4.50" required>
    </div>
  </div>
  <div class="p-field">
    <label for="unit_cost">Cost per piece (₼)</label>
    <input class="p-input num" id="unit_cost" name="unit_cost" value="${p ? money2(p.unit_cost) : ''}" inputmode="decimal" placeholder="optional, e.g. 2.50">
    <span class="p-field__hint">What one piece costs us. Deliveries update it by themselves.</span>
  </div>
  <div class="p-field">
    <span>Who brings it</span>
    ${suppliers.length === 0
      ? html`<span class="p-field__hint">No suppliers yet — add them on <a class="p-link" href="/admin/suppliers">Suppliers</a>.</span>`
      : html`
    <div class="p-choices">
      ${suppliers.map((s) => html`
      <label class="p-choice"><input type="checkbox" name="supplier_ids" value="${s.id}" ${chosen.includes(s.id) ? 'checked' : ''}><span>${s.name}</span></label>`)}
    </div>
    <span class="p-field__hint">It shows in that supplier’s order form.</span>`}
  </div>`;
}

function historyTable(history: StockMove[], withItem: boolean): SafeHtml {
  if (history.length === 0) return emptyState('No changes yet', 'Sales, staff use, deliveries, counts and waste will be listed here.');
  return html`
  <div class="p-table-wrap">
    <table class="p-table p-table--compact">
      <thead><tr><th>When</th>${withItem ? html`<th>Item</th>` : ''}<th>What</th><th class="r">Change</th><th>Money · note</th></tr></thead>
      <tbody>
        ${history.map((m) => html`
        <tr>
          <td class="t-secondary num p-nowrap">${m.created_at.slice(8, 10)}.${m.created_at.slice(5, 7)} ${m.created_at.slice(11, 16)}</td>
          ${withItem ? html`<td>${m.product}</td>` : ''}
          <td>${REASON_LABEL[m.reason]}${m.order_day_no ? html` <span class="t-secondary num">${orderNo(m.order_day_no)}</span>` : ''}</td>
          <td class="r ${m.qty_delta > 0 ? 'p-delta--plus' : 'p-delta--minus'}">${m.qty_delta > 0 ? `+${m.qty_delta}` : `−${-m.qty_delta}`}</td>
          <td class="t-secondary">${[m.cost ? `${moveValueLabel(m)} ${azn(m.cost)}` : '', m.note ?? ''].filter(Boolean).join(' · ')}</td>
        </tr>`)}
      </tbody>
    </table>
  </div>`;
}
