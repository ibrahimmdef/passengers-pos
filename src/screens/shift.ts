// ─────────────────────────────────────────────────────────────
// SCREENS: SHIFT  (addresses: /pos/shift/open, /pos/shift/close, /pos/shift/:id)
//   Open   → how much cash is in the drawer now
//   Close  → shift summary, count the drawer, see the difference live
//   Report → Z report of a closed shift
// The live difference on the close screen is in public/js/pos.js → initCashCount()
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import { page, type Flash } from './layout.ts';
import { azn } from '../logic/money.ts';
import type { User } from '../logic/auth.ts';
import type { ShiftSummary, Shift } from '../logic/shifts.ts';

const time = (dt: string | null) => (dt ? dt.slice(11, 16) : '—');
const day = (dt: string) => new Date(`${dt.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', {
  weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
});

function authPage(title: string, flash: Flash | null, body: SafeHtml): SafeHtml {
  return page({ title, theme: 'dark', flash, body: html`<main class="p-auth p-auth--wide">${body}</main>` });
}

export function openShiftScreen(user: User, lastShift: Shift | null, flash: Flash | null): SafeHtml {
  const suggested = lastShift?.counted_cash ?? null;
  return authPage('Open shift', flash, html`
  <div class="p-auth__head">
    <span class="p-wordmark p-auth__brand">PASSENGERS</span>
    <h1 class="t-title1">Open a shift</h1>
    <p class="t-subhead t-secondary">Hi ${user.name}. Count the cash in the drawer before you start.</p>
  </div>
  <form class="p-form" method="post" action="/pos/shift/open" style="width:100%;max-width:400px">
    <div class="p-field">
      <label for="cash">Cash in the drawer (₼)</label>
      <input class="p-input num p-input--xl" id="cash" name="cash" inputmode="decimal" placeholder="0.00"
        value="${suggested !== null ? (suggested / 100).toFixed(2) : ''}" required autofocus>
      ${suggested !== null ? html`<span class="p-field__hint">The last shift ended with ${azn(suggested)} counted.</span>` : ''}
    </div>
    <button class="p-btn p-btn--filled p-btn--lg p-btn--block">Open shift</button>
  </form>
  <div class="p-inline" style="justify-content:center">
    ${user.role === 'admin' ? html`<a class="p-btn p-btn--tinted" href="/admin">Go to ERP without a shift</a>` : ''}
    <form method="post" action="/pos/lock"><button class="p-btn p-btn--plain">Lock</button></form>
  </div>`);
}

/** Shift numbers shared by the close screen and the Z report. */
function summaryBlock(z: ShiftSummary): SafeHtml {
  return html`
  <div class="p-stats">
    <div class="p-stat"><span class="t-footnote t-secondary">Sales</span><span class="p-stat__value num">${azn(z.revenue)}</span><span class="t-footnote t-secondary num">${z.orders} paid ${z.orders === 1 ? 'order' : 'orders'}</span></div>
    <div class="p-stat"><span class="t-footnote t-secondary">Cash</span><span class="p-stat__value num">${azn(z.cash)}</span></div>
    <div class="p-stat"><span class="t-footnote t-secondary">Card</span><span class="p-stat__value num">${azn(z.card)}</span></div>
  </div>
  <ul class="p-list">
    <li class="p-row"><div class="p-row__main">Opened</div><span class="p-row__end num">${day(z.shift.opened_at)} ${time(z.shift.opened_at)} · ${z.shift.opened_by_name}</span></li>
    <li class="p-row"><div class="p-row__main">Cash at start</div><span class="p-row__end num">${azn(z.shift.opening_cash)}</span></li>
    ${z.byCashier.map((c) => html`
    <li class="p-row"><div class="p-row__main">${c.name}</div><span class="t-subhead t-secondary num">${c.orders} ${c.orders === 1 ? 'order' : 'orders'}</span><span class="p-row__end num">${azn(c.revenue)}</span></li>`)}
    <li class="p-row"><div class="p-row__main">Staff use <span class="t-footnote t-secondary">not a sale</span></div><span class="p-row__end num">${z.staffItems} ${z.staffItems === 1 ? 'item' : 'items'}</span></li>
    <li class="p-row"><div class="p-row__main">Cancelled orders</div><span class="p-row__end num">${z.voidOrders}${z.voidOrders ? ` · ${azn(z.voidValue)}` : ''}</span></li>
  </ul>`;
}

export function closeShiftScreen(z: ShiftSummary, flash: Flash | null): SafeHtml {
  return authPage('Close shift', flash, html`
  <div class="p-auth__head">
    <h1 class="t-title1">Close shift #${z.shift.id}</h1>
    <p class="t-subhead t-secondary">Check the numbers, count the drawer, then close.</p>
  </div>
  ${summaryBlock(z)}

  ${z.openOrders > 0 ? html`
  <p class="p-alert">${z.openOrders} ${z.openOrders === 1 ? 'table is' : 'tables are'} still open. Pay or cancel ${z.openOrders === 1 ? 'it' : 'them'} before closing.</p>
  <a class="p-btn p-btn--filled p-btn--lg" href="/pos">Back to tables</a>` : html`
  <form class="p-form" method="post" action="/pos/shift/close" data-cash-count data-expected="${z.expectedCash}" style="width:100%;max-width:none">
    <div class="p-cash-row"><span class="t-headline">Expected in the drawer</span><span class="t-title2 num">${azn(z.expectedCash)}</span></div>
    <span class="p-field__hint">Cash at start ${azn(z.shift.opening_cash)} + cash sales ${azn(z.cash)}</span>
    <div class="p-field">
      <label for="counted">Cash you counted (₼)</label>
      <input class="p-input num p-input--xl" id="counted" name="counted" inputmode="decimal" placeholder="0.00" required autofocus>
    </div>
    <div class="p-cash-row"><span class="t-headline">Difference</span><span class="t-title2 num" data-difference>—</span></div>
    <div class="p-field">
      <label for="note">Note (optional)</label>
      <input class="p-input" id="note" name="note" placeholder="e.g. 5 ₼ taken for milk">
    </div>
    <div class="p-form__actions">
      <a class="p-btn p-btn--plain" href="/pos">Cancel</a>
      <button class="p-btn p-btn--filled p-btn--lg">Close shift</button>
    </div>
  </form>`}`);
}

export function zReportScreen(z: ShiftSummary, flash: Flash | null): SafeHtml {
  const diff = (z.shift.counted_cash ?? 0) - (z.shift.expected_cash ?? 0);
  const diffClass = diff === 0 ? 'p-delta--plus' : 'p-delta--minus';
  return authPage(`Shift #${z.shift.id}`, flash, html`
  <div class="p-auth__head">
    <h1 class="t-title1">Shift #${z.shift.id} closed</h1>
    <p class="t-subhead t-secondary num">${day(z.shift.opened_at)} ${time(z.shift.opened_at)} – ${time(z.shift.closed_at)} · closed by ${z.shift.closed_by_name ?? '—'}</p>
  </div>
  ${summaryBlock(z)}
  <ul class="p-list">
    <li class="p-row"><div class="p-row__main">Expected cash</div><span class="p-row__end num">${azn(z.shift.expected_cash ?? 0)}</span></li>
    <li class="p-row"><div class="p-row__main">Counted cash</div><span class="p-row__end num">${azn(z.shift.counted_cash ?? 0)}</span></li>
    <li class="p-row"><div class="p-row__main t-headline">Difference</div><span class="p-row__end num t-headline ${diffClass}">${diff === 0 ? 'Exact' : `${diff > 0 ? '+' : ''}${azn(diff)}`}</span></li>
    ${z.shift.note ? html`<li class="p-row"><div class="p-row__main">Note</div><span class="t-subhead t-secondary">${z.shift.note}</span></li>` : ''}
  </ul>
  <div class="p-inline" style="justify-content:center">
    <a class="p-btn p-btn--filled p-btn--lg" href="/pos/shift/open">Open next shift</a>
    <form method="post" action="/pos/lock"><button class="p-btn p-btn--tinted p-btn--lg">Lock</button></form>
  </div>`);
}
