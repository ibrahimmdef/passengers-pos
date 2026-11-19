// ─────────────────────────────────────────────────────────────
// SHEET: PAYMENT  (slides up when "Pay" is tapped)
//
// Discount (None, 5% … 50%), Cash / Card / Cash + Card, numpad, quick amounts
// (Exact, 5, 10, 20, 50), change calculation.
// Cash + Card: the numpad types the card part, the rest is cash.
// Numpad logic: public/js/pos.js → initPay()
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import { azn, orderNo } from '../logic/money.ts';
import type { Table, OrderWithItems } from '../logic/types.ts';

const QUICK_AMOUNTS = [500, 1000, 2000, 5000]; // in qepik: 5, 10, 20, 50 ₼
const DISCOUNTS = [0, 5, 10, 15, 20, 50];
const NUMPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'];

export function paymentSheet(table: Table, order: OrderWithItems): SafeHtml {
  const quick = QUICK_AMOUNTS.filter((amount) => amount > order.subtotal);

  return html`
<div class="p-sheet-backdrop" data-close></div>
<form class="p-sheet p-pay" role="dialog" aria-modal="true" aria-labelledby="pay-title"
  hx-post="/pos/tables/${table.id}/pay" data-subtotal="${order.subtotal}">

  <div class="p-pay__head">
    <h2 id="pay-title" class="t-title2">Payment · ${table.name}</h2>
    <button type="button" class="p-btn p-btn--plain" data-close>Close</button>
  </div>

  <div class="p-seg p-seg--full" role="tablist" aria-label="Discount">
    ${DISCOUNTS.map((d) => html`<button type="button" role="tab" aria-selected="${d === 0}" data-discount="${d}">${d ? `−${d}%` : 'No discount'}</button>`)}
  </div>

  <div class="p-pay__total">
    <span class="t-headline t-secondary num">Total ${orderNo(order.day_no)} <span data-discount-note></span></span>
    <span class="p-pay__amount num" data-total>${azn(order.subtotal)}</span>
  </div>

  <div class="p-seg p-seg--full" role="tablist" aria-label="Payment method">
    <button type="button" role="tab" aria-selected="true" data-method="cash">Cash</button>
    <button type="button" role="tab" aria-selected="false" data-method="card">Card</button>
    <button type="button" role="tab" aria-selected="false" data-method="split">Cash + Card</button>
  </div>
  <input type="hidden" name="method" value="cash">
  <input type="hidden" name="received" value="">
  <input type="hidden" name="card_part" value="">
  <input type="hidden" name="discount" value="0">

  <div class="p-pay__cash" data-cash>
    <div class="p-pay__screen">
      <span class="t-footnote t-secondary" data-screen-label>Received</span>
      <output class="p-pay__received num" data-received>${azn(order.subtotal)}</output>
    </div>
    <div class="p-quick" data-quick-row>
      <button type="button" class="p-btn p-btn--tinted" data-quick="exact">Exact</button>
      ${quick.map((amount) => html`<button type="button" class="p-btn p-btn--tinted num" data-quick="${amount}">${azn(amount)}</button>`)}
    </div>
    <div class="p-numpad">
      ${NUMPAD_KEYS.map((key) => html`
        <button type="button" class="p-key num" data-key="${key}" aria-label="${key === '⌫' ? 'Delete' : key}">${key}</button>`)}
    </div>
    <div class="p-pay__change">
      <span class="t-headline" data-change-label>Change</span>
      <span class="p-pay__change-amt num" data-change>${azn(0)}</span>
    </div>
  </div>

  <button type="submit" class="p-btn p-btn--filled p-btn--lg p-btn--block" data-submit>Confirm payment</button>
</form>`;
}
