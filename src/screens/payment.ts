// ─────────────────────────────────────────────────────────────
// PƏNCƏRƏ: ÖDƏNİŞ  ("Pay" basılanda aşağıdan açılır)
//
// Cash / Card seçimi, numpad, sürətli məbləğlər (Exact, 5, 10, 20, 50),
// qalıq hesabı. Numpad-in işləməsi: public/js/kassa.js → initPay()
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import { azn, orderNo } from '../logic/money.ts';
import type { Table, OrderWithItems } from '../logic/types.ts';

const QUICK_AMOUNTS = [500, 1000, 2000, 5000]; // qəpiklə: 5, 10, 20, 50 ₼
const NUMPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'];

export function paymentSheet(table: Table, order: OrderWithItems): SafeHtml {
  const quick = QUICK_AMOUNTS.filter((amount) => amount > order.total);

  return html`
<div class="p-sheet-backdrop" data-close></div>
<form class="p-sheet p-pay" role="dialog" aria-modal="true" aria-labelledby="pay-title"
  hx-post="/kassa/tables/${table.id}/pay" data-total="${order.total}">

  <div class="p-pay__head">
    <h2 id="pay-title" class="t-title2">Payment · ${table.name}</h2>
    <button type="button" class="p-btn p-btn--plain" data-close>Close</button>
  </div>

  <div class="p-pay__total">
    <span class="t-headline t-secondary num">Total ${orderNo(order.day_no)}</span>
    <span class="p-pay__amount num">${azn(order.total)}</span>
  </div>

  <div class="p-seg p-seg--full" role="tablist" aria-label="Payment method">
    <button type="button" role="tab" aria-selected="true" data-method="cash">Cash</button>
    <button type="button" role="tab" aria-selected="false" data-method="card">Card</button>
  </div>
  <input type="hidden" name="method" value="cash">
  <input type="hidden" name="received" value="">

  <div class="p-pay__cash" data-cash>
    <div class="p-pay__screen">
      <span class="t-footnote t-secondary">Received</span>
      <output class="p-pay__received num" data-received>${azn(order.total)}</output>
    </div>
    <div class="p-quick">
      <button type="button" class="p-btn p-btn--tinted" data-quick="${order.total}">Exact</button>
      ${quick.map((amount) => html`<button type="button" class="p-btn p-btn--tinted num" data-quick="${amount}">${azn(amount)}</button>`)}
    </div>
    <div class="p-numpad">
      ${NUMPAD_KEYS.map((key) => html`
        <button type="button" class="p-key num" data-key="${key}" aria-label="${key === '⌫' ? 'Delete' : key}">${key}</button>`)}
    </div>
    <div class="p-pay__change">
      <span class="t-headline">Change</span>
      <span class="p-pay__change-amt num" data-change>${azn(0)}</span>
    </div>
  </div>

  <button type="submit" class="p-btn p-btn--filled p-btn--lg p-btn--block" data-submit>Confirm payment</button>
</form>`;
}
