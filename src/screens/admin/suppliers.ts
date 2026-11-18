// ─────────────────────────────────────────────────────────────
// ERP SCREENS: SUPPLIERS
//   /admin/suppliers      everyone we buy from and what we owe each of them
//   /admin/suppliers/:id  one supplier: "Goods taken" (we owe more),
//                         "Payment" (an expense, we owe less), history, details
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, statCard, emptyState, type Flash } from './layout.ts';
import { azn } from '../../logic/money.ts';
import type { Supplier, SupplierEntry } from '../../logic/suppliers.ts';
import type { Shift } from '../../logic/shifts.ts';
import { paidFromSelect, paidFromText } from './expenses.ts';

/** "Owes 50.00 ₼" (red), "Settled" (green) or "Paid ahead 20.00 ₼" */
function owedBadge(owed: number): SafeHtml {
  if (owed > 0) return html`<span class="p-badge p-badge--danger num">We owe ${azn(owed)}</span>`;
  if (owed < 0) return html`<span class="p-badge p-badge--accent num">Paid ahead ${azn(-owed)}</span>`;
  return html`<span class="p-badge p-badge--ready">Settled</span>`;
}

const shortDate = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '—');

export function suppliersScreen(list: Supplier[], flash: Flash | null): SafeHtml {
  const owed = list.reduce((sum, s) => sum + Math.max(0, s.owed), 0);
  return adminPage({
    title: 'Suppliers',
    section: 'suppliers',
    subtitle: 'Who we buy from and what we still owe them.',
    flash,
    body: html`
    <div class="p-stats">
      ${statCard('We owe in total', azn(owed), `${list.filter((s) => s.owed > 0).length} of ${list.length} suppliers`)}
    </div>

    ${list.length === 0
      ? emptyState('No suppliers yet', 'Add the people and companies you buy from (milk, coffee beans, cups …).')
      : html`
    <div class="p-table-wrap">
      <table class="p-table p-table--compact">
        <thead><tr><th>Supplier</th><th>Phone</th><th>Last</th><th class="r">Balance</th><th></th></tr></thead>
        <tbody>
          ${list.map((s) => html`
          <tr class="${s.active ? '' : 'is-muted'}">
            <td><a class="t-headline p-link" href="/admin/suppliers/${s.id}">${s.name}</a>${s.note ? html`<div class="t-footnote t-secondary">${s.note}</div>` : ''}</td>
            <td class="num">${s.phone || '—'}</td>
            <td class="num t-secondary">${shortDate(s.last_date)}</td>
            <td class="r">${owedBadge(s.owed)}</td>
            <td class="r"><a class="p-btn p-btn--tinted p-btn--sm" href="/admin/suppliers/${s.id}">Open</a></td>
          </tr>`)}
        </tbody>
      </table>
    </div>`}

    <section class="p-section">
      <h2>Add a supplier</h2>
      <form class="p-form p-inline" method="post" action="/admin/suppliers" style="max-width:none">
        <input class="p-input" name="name" placeholder="Name, e.g. Milk farm" aria-label="Name" required>
        <input class="p-input num" name="phone" placeholder="Phone (optional)" aria-label="Phone" style="flex:none;width:200px">
        <input class="p-input" name="note" placeholder="What they bring (optional)" aria-label="Note">
        <button class="p-btn p-btn--filled">Add supplier</button>
      </form>
    </section>`,
  });
}

export function supplierScreen(s: Supplier, history: SupplierEntry[], openShift: Shift | null, today: string, flash: Flash | null): SafeHtml {
  return adminPage({
    title: s.name,
    section: 'suppliers',
    subtitle: s.phone ? `${s.phone}${s.note ? ` · ${s.note}` : ''}` : s.note || 'Goods taken and payments.',
    actions: html`<a class="p-btn p-btn--plain" href="/admin/suppliers">‹ All suppliers</a>`,
    flash,
    body: html`
    <div class="p-stats">
      <div class="p-stat">
        <span class="t-footnote t-secondary">Balance</span>
        <span class="p-stat__value num ${s.owed > 0 ? 'p-delta--minus' : ''}">${azn(Math.abs(s.owed))}</span>
        <span>${owedBadge(s.owed)}</span>
      </div>
    </div>

    <div class="p-two-col">
      <section class="p-section">
        <h2>Goods taken, not paid yet</h2>
        <form class="p-form" method="post" action="/admin/suppliers/${s.id}/goods">
          <div class="p-form__row">
            <div class="p-field"><label for="g-amount">Amount (₼)</label><input class="p-input num" id="g-amount" name="amount" inputmode="decimal" placeholder="0.00" required></div>
            <div class="p-field"><label for="g-date">Date</label><input class="p-input num" id="g-date" name="date" type="date" value="${today}" max="${today}" required></div>
          </div>
          <div class="p-field"><label for="g-note">Note</label><input class="p-input" id="g-note" name="note" placeholder="e.g. Milk 40 L" maxlength="160"></div>
          <span class="p-field__hint">We owe them this much more. To also add it to stock, use Ingredients → Received.</span>
          <div class="p-form__actions"><button class="p-btn p-btn--tinted">Add to what we owe</button></div>
        </form>
      </section>

      <section class="p-section">
        <h2>Payment</h2>
        <form class="p-form" method="post" action="/admin/suppliers/${s.id}/pay">
          <div class="p-form__row">
            <div class="p-field"><label for="p-amount">Amount (₼)</label><input class="p-input num" id="p-amount" name="amount" inputmode="decimal" placeholder="${s.owed > 0 ? (s.owed / 100).toFixed(2) : '0.00'}" required></div>
            <div class="p-field"><label for="p-date">Date</label><input class="p-input num" id="p-date" name="date" type="date" value="${today}" max="${today}" required></div>
          </div>
          <div class="p-form__row">
            <div class="p-field"><label for="paid_from">Paid from</label>${paidFromSelect(openShift)}</div>
            <div class="p-field"><label for="p-note">Note</label><input class="p-input" id="p-note" name="note" placeholder="optional" maxlength="160"></div>
          </div>
          <span class="p-field__hint">Written down as an expense (Suppliers). We owe them this much less.</span>
          <div class="p-form__actions"><button class="p-btn p-btn--filled">Record payment</button></div>
        </form>
      </section>
    </div>

    <section class="p-section">
      <h2>History</h2>
      ${history.length === 0
        ? emptyState('Nothing yet', 'Goods taken and payments will be listed here.')
        : html`
      <div class="p-table-wrap">
        <table class="p-table p-table--compact">
          <thead><tr><th>Date</th><th>What</th><th>Note</th><th class="r">Amount</th><th></th></tr></thead>
          <tbody>
            ${history.map((h) => html`
            <tr>
              <td class="num p-nowrap">${shortDate(h.date)}</td>
              <td>${h.kind === 'goods'
                ? html`<span class="p-badge p-badge--wait">Goods taken</span>`
                : html`<span class="p-badge p-badge--ready">Paid</span> <span class="t-footnote t-secondary">${paidFromText(h)}</span>`}</td>
              <td>${h.note}<div class="t-footnote t-secondary">by ${h.by ?? '—'}</div></td>
              <td class="r num t-headline">${h.kind === 'goods' ? '+' : '−'}${azn(h.amount)}</td>
              <td class="r">
                <form method="post" action="${h.kind === 'goods' ? `/admin/suppliers/goods/${h.id}/remove` : `/admin/expenses/${h.id}/remove`}" data-ask="Delete this line? Use it only for a mistake.">
                  <button class="p-btn p-btn--plain p-btn--sm p-btn--danger-text">Delete</button>
                </form>
              </td>
            </tr>`)}
          </tbody>
        </table>
      </div>`}
    </section>

    <section class="p-section">
      <h2>Details</h2>
      <form class="p-form" method="post" action="/admin/suppliers/${s.id}">
        <div class="p-form__row">
          <div class="p-field"><label for="name">Name</label><input class="p-input" id="name" name="name" value="${s.name}" required></div>
          <div class="p-field"><label for="phone">Phone</label><input class="p-input num" id="phone" name="phone" value="${s.phone}"></div>
        </div>
        <div class="p-field"><label for="note">Note</label><input class="p-input" id="note" name="note" value="${s.note}"></div>
        <label class="p-check">
          <span><span class="t-body">Active</span><br><span class="p-field__hint">Turn off when you stop buying from them. History stays.</span></span>
          <input class="p-switch" type="checkbox" name="active" ${s.active ? 'checked' : ''}>
        </label>
        <div class="p-form__actions"><button class="p-btn p-btn--tinted">Save details</button></div>
      </form>
    </section>`,
  });
}
