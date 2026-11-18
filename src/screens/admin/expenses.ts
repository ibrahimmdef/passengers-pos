// ─────────────────────────────────────────────────────────────
// ERP SCREEN: EXPENSES  (address: /admin/expenses?month=2026-11)
//
//   • Top: this month's money in (paid sales), money out (expenses), what is left,
//     and what we still owe suppliers.
//   • "New expense": rent, bills, salaries, repairs … written down when paid.
//   • The month's list: POS cash outs and supplier payments show up here too.
// The daily profit / loss on the dashboard does not include expenses.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, statCard, emptyState, type Flash } from './layout.ts';
import { azn } from '../../logic/money.ts';
import { CATEGORIES, categoryLabel, type Expense, type MonthMoney } from '../../logic/expenses.ts';
import type { Shift } from '../../logic/shifts.ts';
import { monthName, monthSwitcher } from './month.ts';

interface ExpensesData {
  money: MonthMoney;
  list: Expense[];
  people: { id: number; name: string }[];
  suppliers: { id: number; name: string }[];
  openShift: Shift | null;
  today: string;
  previousMonth: string;
  nextMonth: string;
  isCurrentMonth: boolean;
}

export function expensesScreen(d: ExpensesData, flash: Flash | null): SafeHtml {
  const { money, list } = d;
  return adminPage({
    title: 'Expenses',
    section: 'expenses',
    subtitle: `${monthName(money.month)} · Money that left the café. Not part of the daily profit / loss.`,
    actions: monthSwitcher('/admin/expenses', { month: money.month, ...d }),
    flash,
    body: html`
    ${monthCards(money)}

    ${money.byCategory.length ? html`
    <div class="p-choices">
      ${money.byCategory.map((c) => html`<span class="p-badge num">${c.label} · ${azn(c.total)}</span>`)}
    </div>` : ''}

    <section class="p-section">
      <h2>New expense</h2>
      ${expenseForm(d)}
    </section>

    <section class="p-section">
      <h2>${monthName(money.month)} · <span class="num">${azn(money.moneyOut)}</span></h2>
      ${list.length === 0
        ? emptyState('No expenses this month', 'Expenses you write down here and cash taken out on the POS will be listed here.')
        : expenseTable(list)}
    </section>`,
  });
}

/** Money in / money out / left / owed — also used on the dashboard. */
export function monthCards(m: MonthMoney): SafeHtml {
  return html`
  <div class="p-stats">
    ${statCard('Money in', azn(m.moneyIn), `Sales · cash ${azn(m.cashIn)} · card ${azn(m.cardIn)}`)}
    ${statCard('Money out', azn(m.moneyOut), m.byCategory.length ? m.byCategory.slice(0, 2).map((c) => `${c.label} ${azn(c.total)}`).join(' · ') : 'No expenses yet')}
    <div class="p-stat">
      <span class="t-footnote t-secondary">Left this month</span>
      <span class="p-stat__value num ${m.left < 0 ? 'p-delta--minus' : 'p-delta--plus'}">${m.left < 0 ? '−' : ''}${azn(Math.abs(m.left))}</span>
      <span class="t-footnote t-secondary">Money in − money out</span>
    </div>
    <div class="p-stat">
      <span class="t-footnote t-secondary">Owed to suppliers</span>
      <span class="p-stat__value num ${m.owedToSuppliers ? 'p-delta--minus' : ''}">${azn(m.owedToSuppliers)}</span>
      <a class="t-footnote p-link" href="/admin/suppliers">Suppliers ›</a>
    </div>
  </div>`;
}

function expenseForm(d: ExpensesData): SafeHtml {
  return html`
  <form class="p-form" method="post" action="/admin/expenses" style="max-width:720px">
    <div class="p-form__row">
      <div class="p-field">
        <label for="amount">Amount (₼)</label>
        <input class="p-input num" id="amount" name="amount" inputmode="decimal" placeholder="0.00" required>
      </div>
      <div class="p-field">
        <label for="date">Date</label>
        <input class="p-input num" id="date" name="date" type="date" value="${d.today}" max="${d.today}" required>
      </div>
    </div>
    <div class="p-form__row">
      <div class="p-field">
        <label for="category">What for</label>
        <select class="p-select" id="category" name="category">
          ${CATEGORIES.filter((c) => c.id !== 'suppliers').map((c) => html`<option value="${c.id}">${c.label}</option>`)}
        </select>
      </div>
      <div class="p-field">
        <label for="paid_from">Paid from</label>
        ${paidFromSelect(d.openShift)}
      </div>
    </div>
    <div class="p-form__row">
      <div class="p-field">
        <label for="person_id">Person <span class="t-secondary">(for a salary)</span></label>
        <select class="p-select" id="person_id" name="person_id">
          <option value="">—</option>
          ${d.people.map((p) => html`<option value="${p.id}">${p.name}</option>`)}
        </select>
      </div>
      <div class="p-field">
        <label for="note">Note</label>
        <input class="p-input" id="note" name="note" placeholder="e.g. Electricity, October" maxlength="160">
      </div>
    </div>
    <span class="p-field__hint">Paying a supplier? Do it on the <a class="p-link" href="/admin/suppliers">Suppliers</a> page, so what you owe them goes down.</span>
    <div class="p-form__actions">
      <button class="p-btn p-btn--filled">Add expense</button>
    </div>
  </form>`;
}

/** "Bank, card or own pocket" or "POS drawer (shift #12)" — the drawer only while a shift is open. */
export function paidFromSelect(openShift: Shift | null): SafeHtml {
  return html`
  <select class="p-select" id="paid_from" name="paid_from">
    <option value="other">Bank / card / other</option>
    ${openShift ? html`<option value="drawer">POS cash drawer · shift #${openShift.id}</option>` : ''}
  </select>`;
}

/** Where the money came from, as a short text */
export function paidFromText(e: { paid_from: string | null; shift_id?: number | null }): string {
  return e.paid_from === 'drawer' ? `POS drawer${e.shift_id ? ` · shift #${e.shift_id}` : ''}` : 'Bank / other';
}

function expenseTable(list: Expense[]): SafeHtml {
  return html`
  <div class="p-table-wrap">
    <table class="p-table p-table--compact">
      <thead><tr><th>Date</th><th>What for</th><th>Note</th><th>Paid from</th><th class="r">Amount</th><th></th></tr></thead>
      <tbody>
        ${list.map((e) => html`
        <tr>
          <td class="num p-nowrap">${e.date.slice(8, 10)}.${e.date.slice(5, 7)}</td>
          <td><span class="p-badge">${categoryLabel(e.category)}</span></td>
          <td>
            ${e.supplier_name ? html`<a class="p-link" href="/admin/suppliers/${e.supplier_id}">${e.supplier_name}</a>${e.note ? ' · ' : ''}` : ''}
            ${e.person_name ? html`<strong>${e.person_name}</strong>${e.note ? ' · ' : ''}` : ''}${e.note}
            <div class="t-footnote t-secondary">by ${e.created_by_name ?? '—'}</div>
          </td>
          <td class="t-secondary p-nowrap">${paidFromText(e)}</td>
          <td class="r num t-headline">${azn(e.amount)}</td>
          <td class="r">
            <form method="post" action="/admin/expenses/${e.id}/remove" data-ask="Delete this expense? Use it only for a mistake.">
              <button class="p-btn p-btn--plain p-btn--sm p-btn--danger-text">Delete</button>
            </form>
          </td>
        </tr>`)}
      </tbody>
    </table>
  </div>`;
}
