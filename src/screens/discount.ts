// ─────────────────────────────────────────────────────────────
// SHEET: DISCOUNT  (the "Discount" button on the order, before Pay)
//
//   Either a % of the order (5 … 50%) or a fixed amount in ₼.
//   A % follows the order when items are added; an amount stays the same.
//   "No discount" removes it.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import { azn } from '../logic/money.ts';
import type { Table, OrderWithItems } from '../logic/types.ts';

const PERCENTS = [0, 5, 10, 15, 20, 50];

export function discountSheet(table: Table, order: OrderWithItems): SafeHtml {
  const fixed = order.discount && !order.discount_percent ? (order.discount / 100).toFixed(2) : '';
  return html`
<div class="p-sheet-backdrop" data-close></div>
<form class="p-sheet" role="dialog" aria-modal="true" aria-labelledby="discount-title"
  hx-post="/pos/tables/${table.id}/discount" hx-target="#order" hx-swap="outerHTML">
  <div class="p-pay__head">
    <h2 id="discount-title" class="t-title2">Discount · ${table.name}</h2>
    <button type="button" class="p-btn p-btn--plain" data-close>Close</button>
  </div>
  <p class="t-subhead t-secondary" style="margin:0">Order ${azn(order.subtotal)}. Choose a % or type an amount.</p>

  <div class="p-choices" role="radiogroup" aria-label="Discount %">
    ${PERCENTS.map((p) => html`
    <label class="p-choice"><input type="radio" name="percent" value="${p}" ${(fixed ? p === 0 : p === order.discount_percent) ? 'checked' : ''} data-percent><span>${p ? `−${p}%` : 'No discount'}</span></label>`)}
  </div>

  <div class="p-field">
    <label for="discount-amount">Or an amount (₼)</label>
    <input class="p-input num p-input--xl" id="discount-amount" name="amount" value="${fixed}" inputmode="decimal" placeholder="e.g. 2.00" data-discount-amount>
  </div>

  <button type="submit" class="p-btn p-btn--filled p-btn--lg p-btn--block">Apply</button>
</form>`;
}
