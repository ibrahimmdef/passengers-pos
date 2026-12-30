// ─────────────────────────────────────────────────────────────
// ERP SCREEN: ONE ORDER   /admin/orders/:id   (tap an order number on Sales)
//   What was on the order, what was paid and how.
//   For a paid order two fixes:
//     • Fix payment — the wrong button was pressed (Cash ↔ Card ↔ Cash + Card).
//       The total stays the same; a closed shift's expected cash is worked out again.
//     • Refund — the guest gets all the money back: from the drawer while the shift is open;
//       later from cash or bank, or “money never came” (taken off the sales).
//       The goods were made, so their cost becomes a loss (shown as Treats).
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage } from './layout.ts';
import type { Flash } from './layout.ts';
import { azn, orderNo } from '../../logic/money.ts';
import type { OrderWithItems } from '../../logic/types.ts';
import type { SaleRow } from '../../logic/reports.ts';

interface OrderData {
  order: OrderWithItems;
  row: SaleRow;
  /** The order's shift is still open (a refund is possible) */
  shiftOpen: boolean;
  refundedBy: string | null;
  flash: Flash | null;
}

const STATUS: Record<SaleRow['status'], string> = { open: 'Open', paid: 'Paid', staff: 'Staff use', void: 'Cancelled' };

function paidWith(o: OrderWithItems): string {
  if (o.cash_amount && o.card_amount) return `Cash ${azn(o.cash_amount)} + Card ${azn(o.card_amount)}`;
  return o.card_amount ? 'Card' : 'Cash';
}

export function orderScreen({ order, row, shiftOpen, refundedBy, flash }: OrderData): SafeHtml {
  const canFix = order.status === 'paid' && !order.refunded_at;
  const method = order.cash_amount && order.card_amount ? 'split' : order.card_amount ? 'card' : 'cash';
  return adminPage({
    title: `Order ${orderNo(order.day_no)}`,
    section: 'sales',
    subtitle: `${row.table_name} · ${order.business_date} · ${row.created_at.slice(11, 16)}${row.paid_at ? `–${row.paid_at.slice(11, 16)}` : ''}${row.shift_no ? ` · Shift ${row.shift_no}` : ''}`,
    flash,
    actions: html`<a class="p-btn p-btn--tinted" href="/admin/sales?date=${order.business_date}">‹ Sales of the day</a>`,
    body: html`
    <section class="p-section">
      <p class="t-headline">
        <span class="p-badge ${order.refunded_at ? 'p-badge--danger' : order.status === 'paid' ? 'p-badge--ready' : 'p-badge--accent'}">${order.refunded_at ? 'Refunded' : STATUS[order.status]}</span>
        ${order.status === 'paid' && !order.refunded_at ? html` <span class="t-secondary">${paidWith(order)}</span>` : ''}
      </p>
      ${order.refunded_at ? html`
      <p class="p-notice">Refunded ${azn(order.refunded_amount)}${order.refunded_cash ? ` (cash ${azn(order.refunded_cash)} from the drawer)` : ''} on ${order.refunded_at.slice(0, 16)}${refundedBy ? ` by ${refundedBy}` : ''} · “${order.refund_note ?? ''}”. The goods were made, so their cost counts as a loss (Treats).</p>` : ''}
      <div class="p-table-wrap">
        <table class="p-table p-table--compact">
          <thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Treat</th><th class="r">Price</th><th class="r">Line</th></tr></thead>
          <tbody>
            ${order.items.map((i) => html`
            <tr>
              <td>${i.name}${i.choice ? html`<div class="t-footnote t-secondary">${i.choice}</div>` : ''}</td>
              <td class="r num">${i.qty}</td>
              <td class="r num">${i.treat_qty || html`<span class="t-secondary">—</span>`}</td>
              <td class="r num t-secondary">${azn(i.unit_price)}</td>
              <td class="r num">${azn(i.line_total)}</td>
            </tr>`)}
            ${order.discount ? html`<tr><td colspan="4">Discount${order.discount_percent ? ` ${order.discount_percent}%` : ''}</td><td class="r num p-delta--minus">−${azn(order.discount)}</td></tr>` : ''}
            <tr class="p-table__total"><td colspan="4">Total</td><td class="r num t-headline">${azn(order.total)}</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    ${canFix ? html`
    <section class="p-section">
      <h2 class="t-title3">Fix payment</h2>
      <p class="t-footnote t-secondary">Wrong button at the till? Choose how the guest really paid. The total (${azn(order.total)}) stays the same.</p>
      <form class="p-inline" method="post" action="/admin/orders/${order.id}/payment" style="flex-wrap:wrap">
        <select class="p-select" name="method" aria-label="Paid with" style="max-width:180px">
          <option value="cash" ${method === 'cash' ? 'selected' : ''}>Cash</option>
          <option value="card" ${method === 'card' ? 'selected' : ''}>Card</option>
          <option value="split" ${method === 'split' ? 'selected' : ''}>Cash + Card</option>
        </select>
        <input class="p-input num" name="card_part" inputmode="decimal" placeholder="Card part, ₼ (Cash + Card)" aria-label="Card part" value="${method === 'split' ? (order.card_amount / 100).toFixed(2) : ''}" style="max-width:240px">
        <button class="p-btn p-btn--tinted">Save payment</button>
      </form>
    </section>

    <section class="p-section">
      <h2 class="t-title3">Refund</h2>
      ${shiftOpen ? html`
      <p class="t-footnote t-secondary">The guest gets all ${azn(order.total)} back${order.cash_amount ? ` — ${azn(order.cash_amount)} in cash from the drawer` : ' on the card'}. The sale becomes 0; what was made counts as a loss.</p>
      <form class="p-inline" method="post" action="/admin/orders/${order.id}/refund" style="flex-wrap:wrap"
        data-ask="Give back ${azn(order.total)}? This can’t be undone.">
        <input class="p-input" name="note" placeholder="Why? e.g. cold coffee" aria-label="Why" required style="max-width:320px">
        <button class="p-btn p-btn--tinted p-btn--danger-text">Refund ${azn(order.total)}</button>
      </form>` : html`
      <p class="t-footnote t-secondary">This order’s shift is closed. The sale becomes 0 and what was made counts as a loss. Choose what happened:</p>
      <form class="p-form" method="post" action="/admin/orders/${order.id}/refund" style="max-width:640px"
        data-ask="Take ${azn(order.total)} off the sales? This can’t be undone.">
        <div class="p-choices" role="radiogroup" aria-label="What happened">
          <label class="p-choice"><input type="radio" name="from" value="cash" checked><span>Given back in cash</span></label>
          <label class="p-choice"><input type="radio" name="from" value="bank"><span>Given back by bank / card</span></label>
          <label class="p-choice"><input type="radio" name="from" value="none"><span>Money never came</span></label>
        </div>
        <input class="p-input" name="note" placeholder="Why? e.g. guest came back, card payment failed" aria-label="Why" required>
        <div class="p-form__actions"><button class="p-btn p-btn--tinted p-btn--danger-text">Refund ${azn(order.total)}</button></div>
      </form>
      <p class="t-footnote t-secondary">Given back: the money leaves Cash or Bank today (ERP → Cash &amp; bank); give cash from the safe, not the POS drawer. Never came: the shift’s drawer is worked out again without it.</p>`}
    </section>` : ''}`,
  });
}
