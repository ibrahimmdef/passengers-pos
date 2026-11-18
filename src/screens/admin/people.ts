// ─────────────────────────────────────────────────────────────
// ERP SCREENS: USERS and SHIFTS
//   /admin/users      people who can log in, their role and PIN
//   /admin/users/:id  edit a person (name, role, new PIN, active)
//   /admin/shifts     all shifts with sales and cash difference
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, emptyState, type Flash } from './layout.ts';
import { azn } from '../../logic/money.ts';
import type { User } from '../../logic/auth.ts';
import type { Shift } from '../../logic/shifts.ts';

export function usersScreen(users: User[], flash: Flash | null): SafeHtml {
  return adminPage({
    title: 'Users',
    section: 'users',
    subtitle: 'People who can log in to the POS. Admins can also open the ERP.',
    flash,
    body: html`
    <div class="p-table-wrap">
      <table class="p-table">
        <thead><tr><th>Name</th><th>Role</th><th>PIN</th><th>Status</th><th></th></tr></thead>
        <tbody>
          ${users.map((u) => html`
          <tr class="${u.active ? '' : 'is-muted'}">
            <td class="t-headline">${u.name}</td>
            <td>${u.role === 'admin' ? html`<span class="p-badge p-badge--accent">Admin</span>` : 'Cashier'}</td>
            <td>${u.has_pin ? 'Set' : html`<span class="p-badge p-badge--wait">No PIN — can’t log in</span>`}</td>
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
        <span><span class="t-body">Active</span><br><span class="p-field__hint">Turn off when someone leaves. They are logged out at once; their past orders stay.</span></span>
        <input class="p-switch" type="checkbox" name="active" ${u.active ? 'checked' : ''}>
      </label>
      <div class="p-form__actions">
        <a class="p-btn p-btn--plain" href="/admin/users">Cancel</a>
        <button class="p-btn p-btn--filled">Save changes</button>
      </div>
    </form>`,
  });
}

const when = (dt: string | null) => (dt ? `${dt.slice(8, 10)}.${dt.slice(5, 7)} ${dt.slice(11, 16)}` : '—');

export function shiftsScreen(shifts: (Shift & { revenue: number; orders: number })[], flash: Flash | null = null): SafeHtml {
  return adminPage({
    title: 'Shifts',
    section: 'shifts',
    subtitle: 'Each shift with its sales and the cash difference at closing.',
    flash,
    body: shifts.length === 0
      ? emptyState('No shifts yet', 'Shifts are opened on the POS before selling.')
      : html`
    <div class="p-table-wrap">
      <table class="p-table">
        <thead><tr>
          <th>Shift</th><th>Opened</th><th>Closed</th><th class="r">Sales</th>
          <th class="r">Expected cash</th><th class="r">Counted</th><th class="r">Difference</th><th></th>
        </tr></thead>
        <tbody>
          ${shifts.map((s) => {
            const diff = s.closed_at ? (s.counted_cash ?? 0) - (s.expected_cash ?? 0) : null;
            return html`
          <tr>
            <td class="t-headline num">#${s.id}</td>
            <td class="num">${when(s.opened_at)} <span class="t-secondary">${s.opened_by_name}</span></td>
            <td class="num">${s.closed_at ? html`${when(s.closed_at)} <span class="t-secondary">${s.closed_by_name ?? ''}</span>` : html`<span class="p-badge p-badge--ready">Open now</span>`}</td>
            <td class="r">${azn(s.revenue)} <span class="t-secondary">· ${s.orders}</span></td>
            <td class="r">${s.expected_cash !== null ? azn(s.expected_cash) : '—'}</td>
            <td class="r">${s.counted_cash !== null ? azn(s.counted_cash) : '—'}</td>
            <td class="r">${diff === null ? '—' : diff === 0
              ? html`<span class="p-badge p-badge--ready">Exact</span>`
              : html`<span class="p-badge p-badge--danger">${diff > 0 ? '+' : ''}${azn(diff)}</span>`}</td>
            <td class="r p-nowrap">${s.closed_at ? html`
              <a class="p-btn p-btn--plain p-btn--sm" href="/pos/shift/${s.id}">Report</a>
              <form method="post" action="/admin/shifts/${s.id}/print" style="display:inline"><button class="p-btn p-btn--plain p-btn--sm">Print Z</button></form>` : ''}</td>
          </tr>`;
          })}
        </tbody>
      </table>
    </div>`,
  });
}
