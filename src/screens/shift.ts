// ─────────────────────────────────────────────────────────────
// SCREENS: SHIFT  (addresses: /pos/shift/open, /pos/shift/close, /pos/shift/handover, /pos/shift/:id)
//   Open      → how much cash is in the drawer now
//   Close     → shift summary, X report, count the drawer (live difference),
//               then "Close shift" or "Hand over" to the next person
//   Hand over → next person picks their name and types their PIN
//   Report    → Z report of a closed shift (can be printed any time later)
//   Reports   → recent days (whole-day report) and shifts (Z reports; X for the open shift);
//               staff get today only, an admin every day
//   Day       → /pos/day/2026-11-18: one working day, all shifts together, everything sold
// The live difference on the close screen is in public/js/pos.js → initCashCount()
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import { lowStockConfirm } from './low-stock.ts';
import type { LowItem } from '../logic/stock.ts';
import { page, type Flash } from './layout.ts';
import { azn } from '../logic/money.ts';
import type { User } from '../logic/auth.ts';
import type { ShiftSummary, Shift, DrawerRow } from '../logic/shifts.ts';
import type { DayReport, WorkDay } from '../logic/reports.ts';
import { personCard, pinPad } from './login.ts';

const time = (dt: string | null) => (dt ? dt.slice(11, 16) : '—');
const day = (dt: string) => new Date(`${dt.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', {
  weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
});

function authPage(title: string, flash: Flash | null, body: SafeHtml): SafeHtml {
  return page({ title, theme: 'dark', flash, body: html`<main class="p-auth p-auth--wide">${body}</main>` });
}

export function openShiftScreen(user: User, lastShift: Shift | null, mayOpenReport: boolean, flash: Flash | null): SafeHtml {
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
    ${lastShift?.closed_at && mayOpenReport ? html`<a class="p-btn p-btn--tinted" href="/pos/shift/${lastShift.id}">Z report of shift ${lastShift.shift_no}, ${day(lastShift.work_day)}</a>` : ''}
    <a class="p-btn p-btn--plain" href="/pos/reports">All reports</a>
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
    ${z.discount ? html`<li class="p-row"><div class="p-row__main">Discounts <span class="t-footnote t-secondary">already off the sales</span></div><span class="t-subhead t-secondary num">${z.discountOrders}</span><span class="p-row__end num">−${azn(z.discount)}</span></li>` : ''}
    ${z.treatItems ? html`<li class="p-row"><div class="p-row__main">Treats <span class="t-footnote t-secondary">free for guests, at cost</span></div><span class="t-subhead t-secondary num">${z.treatItems}</span><span class="p-row__end num">${azn(z.treatCost)}</span></li>` : ''}
    <li class="p-row"><div class="p-row__main">Staff use <span class="t-footnote t-secondary">not a sale</span></div><span class="p-row__end num">${z.staffItems} ${z.staffItems === 1 ? 'item' : 'items'}</span></li>
    ${z.cashOut ? html`<li class="p-row"><div class="p-row__main">Cash out <span class="t-footnote t-secondary">taken from the drawer</span></div><span class="t-subhead t-secondary num">${z.cashOutCount}</span><span class="p-row__end num p-delta--minus">−${azn(z.cashOut)}</span></li>` : ''}
    <li class="p-row"><div class="p-row__main">Cancelled orders</div><span class="p-row__end num">${z.voidOrders}${z.voidOrders ? ` · ${azn(z.voidValue)}` : ''}</span></li>
    ${z.refunds ? html`<li class="p-row"><div class="p-row__main">Refunds</div><span class="p-row__end num">${z.refunds} · −${azn(z.refundValue)}${z.refundCash ? ` (cash ${azn(z.refundCash)})` : ''}</span></li>` : ''}
    ${z.openOrders ? html`<li class="p-row"><div class="p-row__main">Open tables <span class="t-footnote t-secondary">move to the next shift</span></div><span class="p-row__end num">${z.openOrders} · ${azn(z.openValue)}</span></li>` : ''}
  </ul>`;
}

export function closeShiftScreen(z: ShiftSummary, canPrintReports: boolean, flash: Flash | null, low: LowItem[] = []): SafeHtml {
  return authPage('Close shift', flash, html`
  <div class="p-auth__head">
    <h1 class="t-title1">Close shift ${z.shift.shift_no}</h1>
    <p class="t-subhead t-secondary">Check the numbers, count the drawer, then close or hand over.</p>
  </div>
  ${canPrintReports ? html`
  <form method="post" action="/pos/shift/x" style="text-align:center">
    <button class="p-btn p-btn--tinted">Print X report</button>
  </form>` : ''}
  ${summaryBlock(z)}

  ${z.openOrders > 0 ? html`
  <p class="p-note">${z.openOrders} open ${z.openOrders === 1 ? 'table' : 'tables'} (${azn(z.openValue)}) will move to the next shift. Nothing is lost.</p>` : ''}
  <form class="p-form" method="post" action="/pos/shift/close" data-cash-count data-expected="${z.expectedCash}" style="width:100%;max-width:none">
    <div class="p-cash-row"><span class="t-headline">Expected in the drawer</span><span class="t-title2 num">${azn(z.expectedCash)}</span></div>
    <span class="p-field__hint">Cash at start ${azn(z.shift.opening_cash)} + cash sales ${azn(z.cash)}${z.cashOut ? ` − cash out ${azn(z.cashOut)}` : ''}</span>
    <div class="p-field">
      <label for="counted">Cash you counted (₼)</label>
      <input class="p-input num p-input--xl" id="counted" name="counted" inputmode="decimal" placeholder="0.00" required autofocus>
    </div>
    <div class="p-cash-row"><span class="t-headline">Difference</span><span class="t-title2 num" data-difference>—</span></div>
    <div class="p-field">
      <label for="note">Note (optional)</label>
      <input class="p-input" id="note" name="note" placeholder="e.g. 1 ₼ short, coins">
    </div>
    ${lowStockConfirm(low)}
    <div class="p-form__actions">
      <a class="p-btn p-btn--plain" href="/pos">Cancel</a>
      <button class="p-btn p-btn--tinted p-btn--lg" name="action" value="close">Close shift</button>
      <button class="p-btn p-btn--filled p-btn--lg" name="action" value="handover">Hand over ›</button>
    </div>
    <p class="p-field__hint" style="text-align:right">Hand over: the next person starts right away with the counted cash and the open tables.</p>
  </form>`);
}

/** Hand over step 2: who takes over? Then their PIN. */
export function handoverScreen(o: { people: User[]; current: User; selected: User | null; counted: number; note: string; openTables: number }, flash: Flash | null): SafeHtml {
  const query = `counted=${o.counted}&note=${encodeURIComponent(o.note)}`;
  return authPage('Hand over', flash, html`
  <div class="p-auth__head">
    <h1 class="t-title1">Hand over</h1>
    <p class="t-subhead t-secondary">${o.current.name} hands over ${azn(o.counted)} in cash${o.openTables ? ` and ${o.openTables} open ${o.openTables === 1 ? 'table' : 'tables'}` : ''}.</p>
  </div>
  <div class="p-handover">
    <div class="p-people">
      ${o.people.filter((u) => u.id !== o.current.id).map((u) => personCard(u, { href: `/pos/shift/handover?${query}&to=${u.id}`, selected: o.selected?.id === u.id }))}
    </div>
    ${o.selected ? html`
    <div class="p-login__pad">
      ${pinPad(o.selected, `/pos/shift/handover/${o.selected.id}`, {
        submitLabel: `Start shift as ${o.selected.name}`, hidden: { counted: String(o.counted), note: o.note },
      })}
    </div>` : html`<p class="t-subhead t-secondary" style="text-align:center">Who takes over? Tap their name.</p>`}
  </div>
  <a class="p-btn p-btn--plain" href="/pos/shift/close" style="justify-self:center">‹ Back</a>`);
}

export function zReportScreen(z: ShiftSummary, canPrintReports: boolean, flash: Flash | null): SafeHtml {
  const counted = z.shift.counted_cash;
  const diff = counted === null ? null : counted - (z.shift.expected_cash ?? 0);
  const diffClass = diff === 0 ? 'p-delta--plus' : 'p-delta--minus';
  return authPage(`Shift ${z.shift.shift_no}`, flash, html`
  <div class="p-auth__head">
    <h1 class="t-title1">Shift ${z.shift.shift_no} closed</h1>
    <p class="t-subhead t-secondary num">${day(z.shift.opened_at)} ${time(z.shift.opened_at)} – ${time(z.shift.closed_at)} · closed by ${z.shift.closed_by_name ?? '—'}</p>
  </div>
  ${summaryBlock(z)}
  <ul class="p-list">
    <li class="p-row"><div class="p-row__main">Expected cash</div><span class="p-row__end num">${azn(z.shift.expected_cash ?? 0)}</span></li>
    <li class="p-row"><div class="p-row__main">Counted cash</div><span class="p-row__end num">${counted === null ? 'Not counted' : azn(counted)}</span></li>
    <li class="p-row"><div class="p-row__main t-headline">Difference</div><span class="p-row__end num t-headline ${diffClass}">${diff === null ? '—' : diff === 0 ? 'Exact' : `${diff > 0 ? '+' : ''}${azn(diff)}`}</span></li>
    ${z.shift.note ? html`<li class="p-row"><div class="p-row__main">Note</div><span class="t-subhead t-secondary">${z.shift.note}</span></li>` : ''}
  </ul>
  <div class="p-inline" style="justify-content:center">
    ${canPrintReports ? html`<form method="post" action="/pos/shift/${z.shift.id}/print"><button class="p-btn p-btn--tinted p-btn--lg">Print Z report</button></form>` : ''}
    <a class="p-btn p-btn--plain p-btn--lg" href="/pos/reports">All reports</a>
    <a class="p-btn p-btn--filled p-btn--lg" href="/pos">Continue</a>
    <form method="post" action="/pos/lock"><button class="p-btn p-btn--tinted p-btn--lg">Lock</button></form>
  </div>`);
}

/** + green, − red, 0 = "Exact". */
const change = (v: number) => html`<span class="p-row__end num t-headline ${v < 0 ? 'p-delta--minus' : 'p-delta--plus'}">${v === 0 ? 'Exact' : `${v > 0 ? '+' : '−'}${azn(Math.abs(v))}`}</span>`;

/** The drawer shift by shift: what was taken out or put in before a shift, and what was missing or extra in it. */
function drawerBlock(rows: DrawerRow[]): SafeHtml {
  // Kept apart, so money taken out can't hide behind money put in
  const taken = rows.reduce((sum, r) => sum + Math.min(r.between ?? 0, 0), 0);
  const added = rows.reduce((sum, r) => sum + Math.max(r.between ?? 0, 0), 0);
  const during = rows.reduce((sum, r) => sum + (r.during ?? 0), 0);
  return html`
  <h2 class="t-title3" style="margin:0">Cash in the drawer</h2>
  <ul class="p-list">
    ${rows.map((r) => html`
    ${r.between ? html`
    <li class="p-row"><div class="p-row__main"><span class="t-headline">Before shift ${r.shift_no}</span><span class="t-footnote t-secondary num">The last shift ${r.leftCounted ? 'left' : 'should have left'} ${azn(r.left ?? 0)}${r.leftCounted ? '' : ' (not counted)'}, shift ${r.shift_no} started with ${azn(r.opening)}</span></div>${change(r.between)}</li>` : ''}
    <li class="p-row"><div class="p-row__main">Shift ${r.shift_no} · ${r.opened_by_name} <span class="t-footnote t-secondary num">Start ${azn(r.opening)} + cash sales ${azn(r.cashSales)}${r.cashOut ? ` − cash out ${azn(r.cashOut)}` : ''} = ${azn(r.expected)}${r.counted === null ? '' : ` · counted ${azn(r.counted)}`}</span></div>${
      r.during !== null ? change(r.during) : html`<span class="p-row__end t-secondary">${r.closed_at ? 'Not counted' : 'Open'}</span>`}</li>`)}
    <li class="p-row"><div class="p-row__main t-headline">Taken out between shifts</div>${taken ? change(taken) : html`<span class="p-row__end num">${azn(0)}</span>`}</li>
    ${added ? html`<li class="p-row"><div class="p-row__main t-headline">Put in between shifts</div>${change(added)}</li>` : ''}
    <li class="p-row"><div class="p-row__main t-headline">Missing or extra in the shifts</div>${during ? change(during) : html`<span class="p-row__end num">${azn(0)}</span>`}</li>
  </ul>`;
}

/** One working day: totals, its shifts, everything sold — and the button to print it. */
export function dayReportScreen(r: DayReport, canPrintReports: boolean, flash: Flash | null): SafeHtml {
  return authPage('Day report', flash, html`
  <div class="p-auth__head">
    <h1 class="t-title1">${day(r.date)} · whole day</h1>
    <p class="t-subhead t-secondary">${r.shifts.length} ${r.shifts.length === 1 ? 'shift' : 'shifts'}${r.shifts.some((s) => !s.shift.closed_at) ? ' · one is still open, totals so far' : ''}. A day ends at 02:00.</p>
  </div>
  <div class="p-stats">
    <div class="p-stat"><span class="t-footnote t-secondary">Sales</span><span class="p-stat__value num">${azn(r.day.revenue)}</span><span class="t-footnote t-secondary num">${r.day.orders} paid ${r.day.orders === 1 ? 'order' : 'orders'}</span></div>
    <div class="p-stat"><span class="t-footnote t-secondary">Cash</span><span class="p-stat__value num">${azn(r.day.cash)}</span></div>
    <div class="p-stat"><span class="t-footnote t-secondary">Card</span><span class="p-stat__value num">${azn(r.day.card)}</span></div>
  </div>
  <ul class="p-list">
    ${r.shifts.map((s) => html`
    <li class="p-row"><div class="p-row__main">Shift ${s.shift.shift_no} <span class="t-footnote t-secondary num">${time(s.shift.opened_at)}–${s.shift.closed_at ? time(s.shift.closed_at) : 'open'} · ${s.shift.opened_by_name}</span></div><span class="p-row__end num">${azn(s.revenue)}</span></li>`)}
    ${r.otherDay ? html`<li class="p-row"><div class="p-row__main">Tables opened or paid on another day <span class="t-footnote t-secondary">a sale belongs to the day its table was opened</span></div><span class="p-row__end num">${r.otherDay > 0 ? '' : '−'}${azn(Math.abs(r.otherDay))}</span></li>` : ''}
    ${r.day.discount ? html`<li class="p-row"><div class="p-row__main">Discounts <span class="t-footnote t-secondary">already off the sales</span></div><span class="p-row__end num">−${azn(r.day.discount)}</span></li>` : ''}
    ${r.cashOut ? html`<li class="p-row"><div class="p-row__main">Cash out <span class="t-footnote t-secondary">taken from the drawer</span></div><span class="p-row__end num p-delta--minus">−${azn(r.cashOut)}</span></li>` : ''}
    ${r.day.treatItems ? html`<li class="p-row"><div class="p-row__main">Treats</div><span class="p-row__end num">${r.day.treatItems} ${r.day.treatItems === 1 ? 'item' : 'items'}</span></li>` : ''}
    <li class="p-row"><div class="p-row__main">Staff use <span class="t-footnote t-secondary">not a sale</span></div><span class="p-row__end num">${r.staffItems} ${r.staffItems === 1 ? 'item' : 'items'}</span></li>
  </ul>
  ${r.drawer.length ? drawerBlock(r.drawer) : ''}
  ${r.products.length ? html`
  <h2 class="t-title3" style="margin:0">Sold</h2>
  <ul class="p-list">
    ${r.products.map((p) => html`
    <li class="p-row"><div class="p-row__main">${p.name}</div><span class="t-subhead t-secondary num">× ${p.qty}</span><span class="p-row__end num">${azn(p.revenue)}</span></li>`)}
  </ul>` : ''}
  <div class="p-inline" style="justify-content:center">
    ${canPrintReports && r.shifts.length ? html`<form method="post" action="/pos/day/${r.date}/print"><button class="p-btn p-btn--filled p-btn--lg">Print day report</button></form>` : ''}
    <a class="p-btn p-btn--plain p-btn--lg" href="/pos/reports">All reports</a>
  </div>`);
}

/** Reports list in the POS: every recent shift with its Z report; X for the open one. */
export function reportsScreen(days: WorkDay[], list: (Shift & { revenue: number })[], canPrintReports: boolean, onlyToday: boolean, flash: Flash | null): SafeHtml {
  const open = list.find((s) => !s.closed_at);
  return authPage('Reports', flash, html`
  <div class="p-auth__head">
    <h1 class="t-title1">Reports</h1>
    <p class="t-subhead t-secondary">${onlyToday ? 'Today only. Older reports are for admins.' : 'A whole day with all its shifts, or one shift (Z report).'}</p>
  </div>
  ${days.length ? html`
  <h2 class="t-title3" style="margin:0">Whole day</h2>
  <ul class="p-list">
    ${days.map((d) => html`
    <li>
      <a class="p-row p-row--link" href="/pos/day/${d.date}">
        <div class="p-row__main">
          <span class="t-headline">${day(d.date)}</span>
          <span class="t-footnote t-secondary num">${d.orders} paid ${d.orders === 1 ? 'order' : 'orders'} · ${d.shifts} ${d.shifts === 1 ? 'shift' : 'shifts'}</span>
        </div>
        <span class="t-subhead num">${azn(d.revenue)}</span>
        <span class="p-row__end t-secondary">Day report ›</span>
      </a>
    </li>`)}
  </ul>
  <h2 class="t-title3" style="margin:0">Shifts</h2>` : ''}
  ${open && canPrintReports ? html`
  <form method="post" action="/pos/shift/x?back=/pos/reports" style="text-align:center">
    <button class="p-btn p-btn--tinted">Print X report · shift ${open.shift_no} (open)</button>
  </form>` : ''}
  ${list.filter((s) => s.closed_at).length === 0
    ? html`<p class="t-subhead t-secondary" style="text-align:center">No closed shifts yet.</p>`
    : html`
  <ul class="p-list">
    ${list.filter((s) => s.closed_at).map((s) => html`
    <li>
      <a class="p-row p-row--link" href="/pos/shift/${s.id}">
        <div class="p-row__main">
          <span class="t-headline num">${day(s.work_day)} · Shift ${s.shift_no}</span>
          <span class="t-footnote t-secondary num">${time(s.opened_at)}–${time(s.closed_at)} · ${s.opened_by_name}${s.closed_by_name && s.closed_by_name !== s.opened_by_name ? ` → ${s.closed_by_name}` : ''}</span>
        </div>
        <span class="t-subhead num">${azn(s.revenue)}</span>
        <span class="p-row__end t-secondary">Z report ›</span>
      </a>
    </li>`)}
  </ul>`}
  <a class="p-btn p-btn--plain" href="/pos" style="justify-self:center">‹ Back</a>`);
}
