// ─────────────────────────────────────────────────────────────
// ERP SCREEN: EXPENSES  (address: /admin/expenses?month=2026-11)
//
//   • Top: what was spent this month, salaries paid, and what we owe suppliers.
//   • "New expense": Market · Repairs · Extra · Other — amount, note, cash or bank.
//   • Salaries: each person's monthly salary, what they got this month, "Pay".
//   • The month's list: POS cash outs, salary and supplier payments too.
// Expenses count on the day they were paid (monthly report → net profit).
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, statCard, emptyState, type Flash } from './layout.ts';
import { azn } from '../../logic/money.ts';
import { EXPENSE_CHOICES, categoryLabel, type Expense, type MonthMoney } from '../../logic/expenses.ts';
import type { PayrollPerson } from '../../logic/payroll.ts';
import { monthName, monthSwitcher } from './month.ts';

interface ExpensesData {
  money: MonthMoney;
  list: Expense[];
  payroll: PayrollPerson[];
  today: string;
  previousMonth: string;
  nextMonth: string;
  isCurrentMonth: boolean;
}

const money2 = (q: number) => (q / 100).toFixed(2);

export function expensesScreen(d: ExpensesData, flash: Flash | null): SafeHtml {
  const { money, list, payroll } = d;
  const total = (id: string) => money.byCategory.find((c) => c.category === id)?.total ?? 0;
  const salaryTotal = payroll.reduce((sum, p) => sum + p.monthly, 0);
  const salaryPaid = payroll.reduce((sum, p) => sum + p.paid, 0);

  return adminPage({
    title: 'Expenses',
    section: 'expenses',
    subtitle: `${monthName(money.month)} · Money that left the café, on the day it was paid.`,
    actions: monthSwitcher('/admin/expenses', { month: money.month, ...d }),
    flash,
    body: html`
    <div class="p-stats">
      ${statCard('Spent this month', azn(money.moneyOut), `${list.length} ${list.length === 1 ? 'payment' : 'payments'}`)}
      ${statCard('Market', azn(total('supplies')), `Repairs ${azn(total('repairs'))} · Extra ${azn(total('extra'))}`)}
      ${statCard('Salaries paid', azn(salaryPaid), salaryTotal ? `of ${azn(salaryTotal)} this month` : 'Add people below')}
      <div class="p-stat">
        <span class="t-footnote t-secondary">Owed to suppliers</span>
        <span class="p-stat__value num ${money.owedToSuppliers ? 'p-delta--minus' : ''}">${azn(money.owedToSuppliers)}</span>
        <a class="t-footnote p-link" href="/admin/suppliers">Suppliers ›</a>
      </div>
    </div>

    <section class="p-section">
      <h2>New expense</h2>
      ${expenseForm(d.today)}
    </section>

    <section class="p-section">
      <h2>Salaries</h2>
      ${salaries(payroll, d.isCurrentMonth)}
    </section>

    <section class="p-section">
      <h2>${monthName(money.month)} · <span class="num">${azn(money.moneyOut)}</span></h2>
      ${list.length === 0
        ? emptyState('No expenses this month', 'Expenses, salary payments and POS cash outs will be listed here.')
        : expenseTable(list)}
    </section>`,
  });
}

/** Money in / money out / left / owed — used on the dashboard and the monthly report. */
export function monthCards(m: MonthMoney): SafeHtml {
  return html`
  <div class="p-stats">
    ${statCard('Money in', azn(m.moneyIn), `Paid sales · ${m.orders} ${m.orders === 1 ? 'order' : 'orders'}`)}
    ${statCard('Cash in', azn(m.cashIn), m.moneyIn ? `${Math.round((m.cashIn / m.moneyIn) * 100)}% of sales` : 'Paid in cash')}
    ${statCard('Card in', azn(m.cardIn), m.moneyIn ? `${Math.round((m.cardIn / m.moneyIn) * 100)}% of sales` : 'Paid by card')}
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

/** Amount · what for (chips) · note · cash or bank · date */
function expenseForm(today: string): SafeHtml {
  return html`
  <form class="p-form" method="post" action="/admin/expenses" style="max-width:720px">
    <div class="p-choices" role="radiogroup" aria-label="What for">
      ${EXPENSE_CHOICES.map((c, i) => html`
      <label class="p-choice"><input type="radio" name="category" value="${c}" ${i === 0 ? 'checked' : ''}><span>${categoryLabel(c)}</span></label>`)}
    </div>
    <div class="p-form__row">
      <div class="p-field">
        <label for="amount">Amount (₼)</label>
        <input class="p-input num" id="amount" name="amount" inputmode="decimal" placeholder="0.00" required>
      </div>
      <div class="p-field">
        <label for="note">Note</label>
        <input class="p-input" id="note" name="note" placeholder="e.g. Milk and sugar · Rent, November" maxlength="160">
      </div>
    </div>
    <div class="p-form__row">
      <div class="p-field"><span>Paid</span>${paidFromChoice()}</div>
      <div class="p-field">
        <label for="date">Date</label>
        <input class="p-input num" id="date" name="date" type="date" value="${today}" max="${today}" required>
      </div>
    </div>
    <div class="p-form__actions"><button class="p-btn p-btn--filled">Add expense</button></div>
  </form>`;
}

/** People on the payroll: salary, paid this month, left — Pay, change, remove. Add a person below. */
function salaries(payroll: PayrollPerson[], canPay: boolean): SafeHtml {
  return html`
  ${payroll.length === 0 ? emptyState('No salaries yet', 'Add each person with their monthly salary below. Then “Pay” writes down what you give them.') : html`
  <div class="p-table-wrap">
    <table class="p-table p-table--compact">
      <thead><tr><th>Person</th><th class="r">Salary</th><th class="r">Paid</th><th class="r">Left</th><th>${canPay ? 'Pay now' : ''}</th></tr></thead>
      <tbody>
        ${payroll.map((p) => html`
        <tr class="${p.active ? '' : 'is-muted'}">
          <td>
            <details>
              <summary class="t-headline" style="cursor:pointer">${p.name}</summary>
              <form class="p-inline" method="post" action="/admin/salaries/${p.id}" style="margin-top:var(--s2)">
                <input class="p-input p-input--sm" name="name" value="${p.name}" aria-label="Name" required>
                <input class="p-input p-input--sm num p-qty" name="monthly" value="${money2(p.monthly)}" inputmode="decimal" aria-label="Monthly salary">
                <button class="p-btn p-btn--tinted p-btn--sm">Save</button>
              </form>
              <form method="post" action="/admin/salaries/${p.id}/remove" data-ask="Take ${p.name} off the salary list? Payments already made stay.">
                <button class="p-btn p-btn--plain p-btn--sm p-btn--danger-text">Remove from list</button>
              </form>
            </details>
          </td>
          <td class="r num">${azn(p.monthly)}</td>
          <td class="r num">${azn(p.paid)}</td>
          <td class="r num ${p.left ? 'p-delta--minus' : 'p-delta--plus'}">${p.left ? azn(p.left) : 'Paid'}</td>
          <td>
            ${canPay && p.active ? html`
            <form class="p-inline" method="post" action="/admin/salaries/${p.id}/pay">
              <input class="p-input p-input--sm num p-qty" name="amount" value="${p.left ? money2(p.left) : ''}" inputmode="decimal" placeholder="0.00" aria-label="Amount for ${p.name}" required>
              <select class="p-select p-input--sm" name="paid_from" aria-label="Paid from"><option value="cash">Cash</option><option value="bank">Bank</option></select>
              <button class="p-btn p-btn--filled p-btn--sm">Pay</button>
            </form>` : ''}
          </td>
        </tr>`)}
      </tbody>
    </table>
  </div>`}
  <form class="p-inline" method="post" action="/admin/salaries">
    <input class="p-input" name="name" placeholder="Name, e.g. Aysel" aria-label="Name" required style="max-width:240px">
    <input class="p-input num" name="monthly" inputmode="decimal" placeholder="Salary per month, ₼" aria-label="Monthly salary" required style="max-width:200px">
    <button class="p-btn p-btn--tinted">+ Add person</button>
  </form>
  <p class="t-footnote t-secondary" style="margin:0">Each payment is an expense on the day you pay it. Click a name to change the salary.</p>`;
}

/** Cash or Bank — how an ERP expense or supplier payment was paid. (The POS drawer is only for POS "Cash out".) */
export function paidFromChoice(name = 'paid_from', withNone = false, chosen = 'cash'): SafeHtml {
  return html`
  <div class="p-choices">
    ${withNone ? html`<label class="p-choice"><input type="radio" name="${name}" value="" ${chosen === '' ? 'checked' : ''}><span>Not paid</span></label>` : ''}
    <label class="p-choice"><input type="radio" name="${name}" value="cash" ${chosen === 'cash' ? 'checked' : ''}><span>Cash</span></label>
    <label class="p-choice"><input type="radio" name="${name}" value="bank" ${chosen === 'bank' ? 'checked' : ''}><span>Bank</span></label>
  </div>`;
}

/** "Cash", "Bank" or "POS drawer · shift #12" */
export function paidFromText(e: { paid_from: string | null; shift_id?: number | null }): string {
  return e.paid_from === 'drawer' ? `POS drawer${e.shift_id ? ` · shift #${e.shift_id}` : ''}` : e.paid_from === 'bank' ? 'Bank' : 'Cash';
}

function expenseTable(list: Expense[]): SafeHtml {
  return html`
  <div class="p-table-wrap">
    <table class="p-table p-table--compact">
      <thead><tr><th>Date</th><th>What for</th><th>Note</th><th>Paid</th><th class="r">Amount</th><th></th></tr></thead>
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
