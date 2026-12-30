// ─────────────────────────────────────────────────────────────
// ERP SCREENS: USERS and SHIFTS
//   /admin/users      people who can log in, their role and PIN
//   /admin/users/:id  edit a person (name, role, new PIN, active)
//   /admin/shifts     all shifts with sales and cash difference
//   /admin/shifts/:id/cash-out  add a cash out nobody wrote down to a closed shift
//   /admin/shifts/cash  drawer money from shift to shift: left → started with → counted
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, emptyState, removeButton, type Flash } from './layout.ts';
import { azn } from '../../logic/money.ts';
import type { User } from '../../logic/auth.ts';
import type { DrawerRow, Shift, ShiftSummary } from '../../logic/shifts.ts';
import { statCard } from './layout.ts';
import { addedLater, expenseText, type Expense } from '../../logic/expenses.ts';
import { cashOutForm, type CashOutView } from '../cash-out.ts';
import type { SaleRow } from '../../logic/reports.ts';
import { ordersTable } from './sales.ts';
import { monthSwitcher } from './month.ts';

export function usersScreen(users: User[], flash: Flash | null): SafeHtml {
  return adminPage({
    title: 'Users',
    section: 'users',
    subtitle: 'People who can log in to the POS. Admins can also open the ERP.',
    flash,
    body: html`
    <div class="p-table-wrap">
      <table class="p-table">
        <thead><tr><th>Name</th><th>Role</th><th>PIN</th><th>Gets a salary</th><th>Status</th><th></th></tr></thead>
        <tbody>
          ${users.map((u) => html`
          <tr class="${u.active ? '' : 'is-muted'}">
            <td class="t-headline">${u.name}</td>
            <td>${u.role === 'admin' ? html`<span class="p-badge p-badge--accent">Admin</span>` : 'Cashier'}</td>
            <td>${u.has_pin ? 'Set' : html`<span class="p-badge p-badge--wait">No PIN — can’t log in</span>`}</td>
            <td class="t-secondary">${u.gets_salary ? 'Yes' : 'No'}</td>
            <td>${u.active ? html`<span class="p-badge p-badge--ready">Active</span>` : html`<span class="p-badge">Off</span>`}</td>
            <td class="r"><a class="p-btn p-btn--plain p-btn--sm" href="/admin/users/${u.id}">Edit</a></td>
          </tr>`)}
        </tbody>
      </table>
    </div>

    <section class="p-section">
      <h2>Add a person</h2>
      <form class="p-form p-inline" method="post" action="/admin/users" style="max-width:none">
        <input class="p-input" name="name" placeholder="Name" aria-label="Name" required>
        <select class="p-select" name="role" aria-label="Role" style="flex:none;width:140px">
          <option value="cashier">Cashier</option>
          <option value="admin">Admin</option>
        </select>
        <input class="p-input num" name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" placeholder="PIN (4–6 digits)" aria-label="PIN" required style="flex:none;width:170px">
        <button class="p-btn p-btn--filled">Add person</button>
      </form>
    </section>`,
  });
}

export function userFormScreen(u: User, flash: Flash | null): SafeHtml {
  return adminPage({
    title: u.name,
    section: 'users',
    subtitle: 'Leave the PIN empty to keep the current one.',
    actions: html`<a class="p-btn p-btn--plain" href="/admin/users">‹ All users</a>`,
    flash,
    body: html`
    <form class="p-form" method="post" action="/admin/users/${u.id}">
      <div class="p-field">
        <label for="name">Name</label>
        <input class="p-input" id="name" name="name" value="${u.name}" required>
      </div>
      <div class="p-field">
        <label for="role">Role</label>
        <select class="p-select" id="role" name="role">
          <option value="cashier" ${u.role === 'cashier' ? 'selected' : ''}>Cashier — POS only</option>
          <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin — POS and ERP</option>
        </select>
      </div>
      <div class="p-field">
        <label for="pin">New PIN (4–6 digits)</label>
        <input class="p-input num" id="pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" placeholder="${u.has_pin ? 'Keep current PIN' : 'Set a PIN'}">
      </div>
      <label class="p-check">
        <span><span class="t-body">Gets a salary</span><br><span class="p-field__hint">On = their name is shown on the POS under Cash out → Salary. Turn off for the owner, a technician …</span></span>
        <input class="p-switch" type="checkbox" name="gets_salary" ${u.gets_salary ? 'checked' : ''}>
      </label>
      <label class="p-check">
        <span><span class="t-body">Active</span><br><span class="p-field__hint">Turn off when someone leaves. They are logged out at once; their past orders stay.</span></span>
        <input class="p-switch" type="checkbox" name="active" ${u.active ? 'checked' : ''}>
      </label>
      <div class="p-form__actions">
        <a class="p-btn p-btn--plain" href="/admin/users">Cancel</a>
        <button class="p-btn p-btn--filled">Save changes</button>
      </div>
    </form>
    ${removeButton(`/admin/users/${u.id}/remove`, u.name)}`,
  });
}

const when = (dt: string | null) => (dt ? `${dt.slice(8, 10)}.${dt.slice(5, 7)} ${dt.slice(11, 16)}` : '—');

type ShiftRow = Shift & { revenue: number; orders: number };

/** "2026-11-18" → "Wednesday, 18 November" */
const dayTitle = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/** All shifts grouped by working day (the day ends at 02:00), newest day first: Shift 1, Shift 2 … */
export function shiftsScreen(shifts: ShiftRow[], canPrint: boolean, flash: Flash | null = null): SafeHtml {
  const days = new Map<string, ShiftRow[]>();
  for (const s of shifts) days.set(s.work_day, [...(days.get(s.work_day) ?? []), s]);

  return adminPage({
    title: 'Shifts',
    section: 'shifts',
    subtitle: 'Day by day. A working day ends at 02:00. Open a shift to see or print its Z report — any time later.',
    flash,
    actions: html`<a class="p-btn p-btn--tinted" href="/admin/shifts/cash">Cash between shifts</a>`,
    body: shifts.length === 0
      ? emptyState('No shifts yet', 'Shifts are opened on the POS before selling.')
      : html`${[...days].map(([day, list]) => {
        const revenue = list.reduce((sum, s) => sum + s.revenue, 0);
        const orders = list.reduce((sum, s) => sum + s.orders, 0);
        return html`
    <section class="p-section">
      <div class="p-inline" style="justify-content:space-between">
        <h2>${dayTitle(day)} · <span class="num">${azn(revenue)}</span> <span class="t-subhead t-secondary">${orders} ${orders === 1 ? 'order' : 'orders'} · ${list.length} ${list.length === 1 ? 'shift' : 'shifts'}</span></h2>
        ${canPrint ? html`<form method="post" action="/admin/shifts/day/${day}/print"><button class="p-btn p-btn--tinted p-btn--sm">Print day report</button></form>` : ''}
      </div>
      <div class="p-table-wrap">
        <table class="p-table p-table--compact">
          <thead><tr><th>Shift</th><th>Time</th><th>Who</th><th class="r">Sales</th><th class="r">Cash difference</th><th class="r">Report</th></tr></thead>
          <tbody>
            ${[...list].reverse().map((s) => {
              const diff = s.closed_at && s.counted_cash !== null ? s.counted_cash - (s.expected_cash ?? 0) : null;
              return html`
            <tr>
              <td><a class="t-headline p-link" href="/admin/shifts/${s.id}">Shift ${s.shift_no}</a></td>
              <td class="num p-nowrap">${s.opened_at.slice(11, 16)} – ${s.closed_at ? s.closed_at.slice(11, 16) : html`<span class="p-badge p-badge--ready">open</span>`}</td>
              <td>${s.opened_by_name}${s.closed_by_name && s.closed_by_name !== s.opened_by_name ? ` → ${s.closed_by_name}` : ''}${s.closed_at && !s.closed_by_name ? html` <span class="t-footnote t-secondary">· closed by itself</span>` : ''}</td>
              <td class="r">${azn(s.revenue)} <span class="t-secondary">· ${s.orders}</span></td>
              <td class="r">${!s.closed_at ? '—' : diff === null
                ? html`<span class="t-secondary">Not counted</span>`
                : diff === 0
                  ? html`<span class="p-badge p-badge--ready">Exact</span>`
                  : html`<span class="p-badge p-badge--danger">${diff > 0 ? '+' : ''}${azn(diff)}</span>`}</td>
              <td class="r p-nowrap">
                <a class="p-btn p-btn--tinted p-btn--sm" href="/admin/shifts/${s.id}">${s.closed_at ? 'Z report' : 'X report'}</a>
                ${canPrint && s.closed_at ? html`<form method="post" action="/admin/shifts/${s.id}/print" style="display:inline"><button class="p-btn p-btn--plain p-btn--sm">Print Z</button></form>` : ''}
              </td>
            </tr>`;
            })}
          </tbody>
        </table>
      </div>
    </section>`;
      })}`,
  });
}

const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${azn(Math.abs(v))}`;

/** Drawer money from shift to shift: what was left, what the next shift started with, what it counted at the end. */
export function drawerScreen(rows: DrawerRow[], d: { month: string; previousMonth: string; nextMonth: string; isCurrentMonth: boolean }): SafeHtml {
  const sum = (pick: (r: DrawerRow) => number | null) => rows.reduce((t, r) => t + (pick(r) ?? 0), 0);
  const between = sum((r) => r.between);
  const during = sum((r) => r.during);
  const notCounted = rows.filter((r) => r.closed_at && r.counted === null).length;
  const delta = (v: number | null, none: string, zero = 'Same') => (v === null
    ? html`<span class="t-secondary">${none}</span>`
    : v === 0 ? html`<span class="t-secondary">${zero}</span>`
      : html`<span class="t-headline ${v > 0 ? 'p-delta--plus' : 'p-delta--minus'}">${signed(v)}</span>`);

  return adminPage({
    title: 'Cash between shifts',
    section: 'shifts',
    subtitle: 'How the drawer money changed from one shift to the next. Money moved between shifts does not change the profit; money missing or extra inside a counted shift does (Monthly report).',
    actions: html`<div class="p-inline"><a class="p-btn p-btn--plain" href="/admin/shifts">‹ All shifts</a>${monthSwitcher('/admin/shifts/cash', d)}</div>`,
    body: rows.length === 0
      ? emptyState('No shifts in this month', 'Shifts are opened on the POS before selling.')
      : html`
    <div class="p-stats">
      ${statCard('Between shifts', signed(between), between < 0 ? 'taken out while no shift was open' : between > 0 ? 'put in while no shift was open' : 'nothing taken or added')}
      ${statCard('During shifts', signed(during), 'counted − should be · part of the net profit')}
      ${statCard('Not counted', String(notCounted), notCounted ? 'closed by itself at 02:00, cash not counted' : 'every closed shift was counted')}
    </div>
    <div class="p-table-wrap">
      <table class="p-table p-table--compact">
        <thead><tr><th>Shift</th><th class="r">Last shift left</th><th class="r">Started with</th><th class="r">Between shifts</th><th class="r">Cash sales</th><th class="r">Cash out</th><th class="r">Should be</th><th class="r">Counted</th><th class="r">In the shift</th></tr></thead>
        <tbody>
          ${rows.map((r) => html`
          <tr>
            <td><a class="t-headline p-link p-nowrap" href="/admin/shifts/${r.id}">${when(`${r.work_day} 00:00`).slice(0, 5)} · Shift ${r.shift_no}</a>
              <div class="t-footnote t-secondary num">${r.opened_at.slice(11, 16)}–${r.closed_at ? r.closed_at.slice(11, 16) : 'open'} · ${r.opened_by_name}</div></td>
            <td class="r">${r.left === null ? '—' : azn(r.left)}${r.left !== null && !r.leftCounted ? html`<div class="t-footnote t-secondary">not counted</div>` : ''}</td>
            <td class="r">${azn(r.opening)}</td>
            <td class="r">${delta(r.between, 'First shift')}</td>
            <td class="r">${azn(r.cashSales)}</td>
            <td class="r">${r.cashOut ? `−${azn(r.cashOut)}` : '—'}</td>
            <td class="r">${azn(r.expected)}</td>
            <td class="r">${r.counted === null ? '—' : azn(r.counted)}</td>
            <td class="r">${delta(r.during, r.closed_at ? 'Not counted' : 'Open', 'Exact')}</td>
          </tr>`)}
        </tbody>
      </table>
    </div>
    <p class="t-footnote t-secondary" style="margin:0">Between shifts = started with − what the last shift left. Example: a shift ended with 52.00 ₼ and the next one started with 20.00 ₼ → −32.00 ₼ was taken from the drawer in between. “Not counted”: the shift closed by itself, so we use what should have been in the drawer.</p>`,
  });
}

/** One shift: the full Z report (or X report while it is still open), with print buttons. */
export function shiftDetailScreen(z: ShiftSummary, cashOuts: Expense[], orders: SaleRow[], canPrint: boolean, flash: Flash | null): SafeHtml {
  const s = z.shift;
  const closed = Boolean(s.closed_at);
  const diff = closed && s.counted_cash !== null ? s.counted_cash - (s.expected_cash ?? 0) : null;
  const row = (label: string, value: string | SafeHtml) => html`<li class="p-row"><div class="p-row__main">${label}</div><span class="p-row__end num">${value}</span></li>`;

  return adminPage({
    title: `Shift ${s.shift_no} · ${dayTitle(s.work_day)}`,
    section: 'shifts',
    subtitle: closed ? `Z report · ${when(s.opened_at)} – ${when(s.closed_at)}` : `X report · open since ${when(s.opened_at)}`,
    flash,
    actions: html`
    <div class="p-inline">
      <a class="p-btn p-btn--plain" href="/admin/shifts">‹ All shifts</a>
      ${closed ? html`<a class="p-btn p-btn--tinted" href="/admin/shifts/${s.id}/cash-out">+ Forgotten cash out</a>` : ''}
      ${canPrint ? html`
      <form method="post" action="/admin/shifts/${s.id}/print">
        <button class="p-btn p-btn--filled">${closed ? 'Print Z report' : 'Print X report'}</button>
      </form>` : ''}
    </div>`,
    body: html`
    <div class="p-stats">
      ${statCard('Sales', azn(z.revenue), `${z.orders} paid ${z.orders === 1 ? 'order' : 'orders'}`)}
      ${statCard('Cash', azn(z.cash))}
      ${statCard('Card', azn(z.card))}
      ${statCard('Cash difference', diff === null ? '—' : diff === 0 ? 'Exact' : `${diff > 0 ? '+' : ''}${azn(diff)}`, !closed ? 'shift still open' : s.counted_cash === null ? 'cash not counted' : 'counted − expected')}
    </div>
    <div class="p-two-col">
      <ul class="p-list">
        ${row('Opened by', s.opened_by_name)}
        ${row('Closed by', s.closed_by_name ?? '—')}
        ${row('Cash at start', azn(s.opening_cash))}
        ${row('Cash sales', azn(z.cash))}
        ${z.cashOut ? row(`Cash out · ${z.cashOutCount}`, `−${azn(z.cashOut)}`) : ''}
        ${row('Expected cash', azn(closed ? s.expected_cash ?? 0 : z.expectedCash))}
        ${row('Counted cash', s.counted_cash !== null ? azn(s.counted_cash) : '—')}
        ${s.note ? row('Note', s.note) : ''}
      </ul>
      <ul class="p-list">
        ${z.byCashier.map((c) => row(`${c.name} · ${c.orders} ${c.orders === 1 ? 'order' : 'orders'}`, azn(c.revenue)))}
        ${z.discount ? row(`Discounts · ${z.discountOrders}`, `−${azn(z.discount)}`) : ''}
        ${z.treatItems ? row(`Treats · ${z.treatItems} ${z.treatItems === 1 ? 'item' : 'items'}`, `${azn(z.treatCost)} at cost`) : ''}
        ${row('Staff use (not sales)', `${z.staffItems} ${z.staffItems === 1 ? 'item' : 'items'}`)}
        ${row('Cancelled orders', `${z.voidOrders}${z.voidOrders ? ` · ${azn(z.voidValue)}` : ''}`)}
        ${z.refunds ? row('Refunds', `${z.refunds} · −${azn(z.refundValue)}${z.refundCash ? ` (cash ${azn(z.refundCash)})` : ''}`) : ''}
        ${row('Open tables', z.openOrders ? `${z.openOrders} · ${azn(z.openValue)}` : '0')}
      </ul>
    </div>
    ${cashOuts.length ? html`
    <section class="p-section">
      <h2>Cash out · <span class="num">${azn(z.cashOut)}</span></h2>
      <ul class="p-list">
        ${cashOuts.map((e) => row(addedLater(e, s.closed_at)
          ? `${expenseText(e)} · ${e.created_by_name ?? '—'} · added ${when(e.created_at)}`
          : `${e.created_at.slice(11, 16)} · ${expenseText(e)} · ${e.created_by_name ?? '—'}`, html`${azn(e.amount)}
            <form method="post" action="/admin/shifts/${s.id}/cash-out/${e.id}/remove" data-ask="Remove this cash out of ${azn(e.amount)}? Use it only for a mistake: the shift’s expected cash goes up by it." style="display:inline">
              <button class="p-btn p-btn--plain p-btn--sm p-btn--danger-text">Remove</button>
            </form>`))}
      </ul>
    </section>` : ''}

    <section class="p-section">
      <h2>Orders · <span class="num">${orders.length}</span></h2>
      ${orders.length === 0
        ? emptyState('No orders in this shift', 'Orders taken in this shift will show up here.')
        : ordersTable(orders)}
      <p class="t-footnote t-secondary" style="margin:0">“By” is who closed the order. After “Switch user” each sale shows the person who was logged in; “A → B” = A opened it, B closed it.</p>
    </section>`,
  });
}

/** A cash out nobody wrote down: added to its closed shift, so the missing money is explained. */
export function forgottenCashOutScreen(s: Shift, view: Omit<CashOutView, 'list'>, flash: Flash | null): SafeHtml {
  const diff = s.counted_cash === null ? null : s.counted_cash - (s.expected_cash ?? 0);
  return adminPage({
    title: 'Forgotten cash out',
    section: 'shifts',
    subtitle: `Shift ${s.shift_no} · ${dayTitle(s.work_day)}. Only for money taken from the drawer in this shift that nobody wrote down.`,
    actions: html`<a class="p-btn p-btn--plain" href="/admin/shifts/${s.id}">‹ Shift ${s.shift_no}</a>`,
    flash,
    body: html`
    <div class="p-stats">
      ${statCard('Should be', azn(s.expected_cash ?? 0), 'goes down by what you add')}
      ${statCard('Counted', s.counted_cash === null ? '—' : azn(s.counted_cash), s.counted_cash === null ? 'nobody counted' : 'does not change')}
      ${statCard('Cash difference', diff === null ? '—' : diff === 0 ? 'Exact' : signed(diff), diff === 0 ? 'Nothing is missing — adding a cash out will show extra money' : 'counted − should be')}
    </div>
    ${cashOutForm(`/admin/shifts/${s.id}/cash-out`, 'Add to this shift', view)}`,
  });
}
