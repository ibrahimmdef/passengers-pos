// ─────────────────────────────────────────────────────────────
// SHEET: DISCOUNT & TREATS  (the "Discount · Treat" button above Pay)
//
//   Three tabs:
//     %      ready buttons (10, 20, 25, 50) or type your own % on the numpad
//     ₼      type a discount amount on the numpad
//     Treat  "ikram": pick which items are free for the guest (− n +)
//   A % follows the order when items are added; an amount stays the same.
//   Treats are not a sale; their cost is shown as a loss ("Treats").
//   Numpad logic: public/js/pos.js → [data-numpad]
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import { azn } from '../logic/money.ts';
import type { Table, OrderWithItems } from '../logic/types.ts';

export type DiscountTab = 'percent' | 'amount' | 'treat';

const PRESETS = [10, 20, 25, 50];
const NUMPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'];

export function discountSheet(table: Table, order: OrderWithItems, tab: DiscountTab): SafeHtml {
  const base = `/pos/tables/${table.id}`;
  const tabLink = (id: DiscountTab, label: string) => html`
    <button type="button" role="tab" aria-selected="${tab === id}" hx-get="${base}/discount?tab=${id}" hx-target="#sheet-root">${label}</button>`;
  const current = order.discount
    ? `Now: −${order.discount_percent ? `${order.discount_percent}%` : azn(order.discount)} (${azn(order.discount)})`
    : 'No discount now';

  return html`
<div class="p-sheet-backdrop" data-close></div>
<div class="p-sheet p-pay" role="dialog" aria-modal="true" aria-labelledby="discount-title">
  <div class="p-pay__head">
    <h2 id="discount-title" class="t-title2">Discount · ${table.name}</h2>
    <button type="button" class="p-btn p-btn--plain" data-close>Close</button>
  </div>

  <div class="p-seg p-seg--full" role="tablist" aria-label="Discount type">
    ${tabLink('percent', 'Percent %')}
    ${tabLink('amount', 'Amount ₼')}
    ${tabLink('treat', 'Treat')}
  </div>

  <div class="p-pay__total">
    <span class="t-headline t-secondary">Order ${azn(order.subtotal)} <span class="t-footnote">· ${current}</span></span>
    <span class="p-pay__amount num">${azn(order.total)}</span>
  </div>

  ${tab === 'treat' ? treatTab(order) : discountTab(base, tab)}
</div>`;
}

/** % or ₼: ready buttons (for %) and a numpad */
function discountTab(base: string, tab: 'percent' | 'amount'): SafeHtml {
  const isPercent = tab === 'percent';
  return html`
  ${isPercent ? html`
  <form class="p-quick" hx-post="${base}/discount" hx-target="#order" hx-swap="outerHTML">
    ${PRESETS.map((p) => html`<button class="p-btn p-btn--tinted p-btn--lg num" name="percent" value="${p}">−${p}%</button>`)}
  </form>` : ''}

  <form class="p-pay__cash" hx-post="${base}/discount" hx-target="#order" hx-swap="outerHTML"
    data-numpad data-suffix="${isPercent ? '%' : ' ₼'}" data-max-decimals="${isPercent ? 0 : 2}">
    <input type="hidden" name="${isPercent ? 'percent' : 'amount'}" value="">
    <div class="p-pay__screen">
      <span class="t-footnote t-secondary">${isPercent ? 'Your own %' : 'Discount amount'}</span>
      <output class="p-pay__received num" data-np-out>0${isPercent ? '%' : ' ₼'}</output>
    </div>
    <div class="p-numpad">
      ${NUMPAD_KEYS.map((key) => html`
        <button type="button" class="p-key num" data-np-key="${key}" ${isPercent && key === '.' ? 'disabled' : ''} aria-label="${key === '⌫' ? 'Delete' : key}">${key}</button>`)}
    </div>
    <button class="p-btn p-btn--filled p-btn--lg p-btn--block" data-np-submit disabled>Apply discount</button>
  </form>

  <form hx-post="${base}/discount" hx-target="#order" hx-swap="outerHTML">
    <input type="hidden" name="percent" value="0">
    <button class="p-btn p-btn--plain p-btn--danger-text p-btn--block">No discount</button>
  </form>`;
}

/** Treat: each line with how many are free (− n +) */
function treatTab(order: OrderWithItems): SafeHtml {
  return html`
  <p class="t-subhead t-secondary" style="margin:0">Free for the guest (ikram). Not a sale — the cost is counted as “Treats”.</p>
  <ul class="p-list">
    ${order.items.map((i) => html`
    <li class="p-row">
      <div class="p-row__main">
        <span class="t-headline">${i.name}</span>${i.choice ? html`<span class="t-footnote t-secondary">${i.choice}</span>` : ''}
        <span class="t-footnote t-secondary num">${i.qty} × ${azn(i.unit_price)}${i.treat_qty ? html` · <span class="p-new">${i.treat_qty} free</span>` : ''}</span>
      </div>
      <div class="p-stepper">
        <button aria-label="One less free ${i.name}" ${i.treat_qty === 0 ? 'disabled' : ''}
          hx-post="/pos/treat/${i.id}/dec" hx-target="#sheet-root">−</button>
        <span class="num">${i.treat_qty}</span>
        <button aria-label="One more free ${i.name}" ${i.treat_qty >= i.qty ? 'disabled' : ''}
          hx-post="/pos/treat/${i.id}/inc" hx-target="#sheet-root">+</button>
      </div>
    </li>`)}
  </ul>
  <button type="button" class="p-btn p-btn--filled p-btn--lg p-btn--block" data-close>Done</button>`;
}
