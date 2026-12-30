// ─────────────────────────────────────────────────────────────
// ERP SCREEN: EXPENSES  (address: /admin/expenses?month=2026-11)
//
//   • Top: spent this month, still to pay, monthly payments paid, owed to suppliers.
//   • Early in a month: a reminder of last month's salaries / bills not paid yet.
//   • "Monthly payments": ONE table of salaries and fixed bills (rent, utilities …):
//     amount, paid, left (red) · Pay (amount, date, cash / bank) · Edit · + Add.
//     They are only a plan: nothing is money out until "Pay" writes the expense down,
//     in the month of the date you pick (so a late payment can go into last month).
//   • "New expense": Market · Repairs · Extra · Other + your own types (add / remove below the form).
//   • The month's list: POS cash outs, salary, bill and supplier payments too.
// Expenses count on the day they were paid (monthly report → net profit).
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, statCard, emptyState, type Flash } from './layout.ts';
import { azn } from '../../logic/money.ts';
import { categoryLabel, type Expense, type ExpenseType, type MonthMoney } from '../../logic/expenses.ts';
import type { PayrollPerson } from '../../logic/payroll.ts';
import { monthName, monthSwitcher } from './month.ts';

interface ExpensesData {
  money: MonthMoney;
  list: Expense[];
  /** Monthly payments: salaries and bills */
  payroll: PayrollPerson[];
  /** Last month's salaries / bills not paid yet (only on the current month) */
  lastMonthUnpaid: PayrollPerson[];
  /** What can be chosen for a new expense */
  choices: { id: string; label: string }[];
  /** Your own expense types */
  types: ExpenseType[];
  today: string;
  previousMonth: string;
  nextMonth: string;
  isCurrentMonth: boolean;
  /** The › button works (up to next month) */
  canGoNext: boolean;
}

const money2 = (q: number) => (q / 100).toFixed(2);
const kindText = (p: PayrollPerson) => (p.kind === 'bill' ? 'Bill' : 'Salary');

export function expensesScreen(d: ExpensesData, flash: Flash | null): SafeHtml {
  const { money, list, payroll } = d;
  const planned = payroll.filter((p) => p.active).reduce((sum, p) => sum + p.monthly, 0);
  const paid = payroll.reduce((sum, p) => sum + p.paid, 0);
  const month = money.month;
  // a payment from this page goes in on this date: today, the last day of an earlier month,
  // or the 1st of next month (paying ahead)
  const isNextMonth = month > d.today.slice(0, 7);
  const payDate = d.isCurrentMonth ? d.today : isNextMonth ? `${month}-01` : lastDay(month);
  const lastMonth = shiftMonthText(month, -1);

  return adminPage({
    title: 'Expenses',
    section: 'expenses',
    subtitle: `${monthName(money.month)} · Money that left the café, on the day it was paid.`,
    actions: monthSwitcher('/admin/expenses', { month: money.month, ...d }),
    flash,
    body: html`
    <div class="p-stats">
      ${statCard('Spent this month', azn(money.moneyOut), `${list.length} ${list.length === 1 ? 'payment' : 'payments'}`)}
      <div class="p-stat">
        <span class="t-footnote t-secondary">Still to pay</span>
        <span class="p-stat__value num ${money.stillToPay ? 'p-delta--minus' : 'p-delta--plus'}">${money.stillToPay ? `−${azn(money.stillToPay)}` : 'All paid'}</span>
        <span class="t-footnote t-secondary">Salaries and bills · not money out yet</span>
      </div>
      ${statCard('Monthly payments paid', azn(paid), planned ? `of ${azn(planned)} this month` : 'Add them below')}
      <div class="p-stat">
        <span class="t-footnote t-secondary">Owed to suppliers</span>
        <span class="p-stat__value num ${money.owedToSuppliers ? 'p-delta--minus' : ''}">${azn(money.owedToSuppliers)}</span>
        <a class="t-footnote p-link" href="/admin/suppliers">Suppliers ›</a>
      </div>
    </div>

    ${d.lastMonthUnpaid.length ? html`
    <section class="p-section p-notice">
      <h2>${monthName(lastMonth)} not paid yet · <span class="num p-delta--minus">−${azn(d.lastMonthUnpaid.reduce((t, p) => t + p.left, 0))}</span></h2>
      ${paymentsTable(d.lastMonthUnpaid, lastDay(lastMonth), d.today, month, false)}
      <p class="t-footnote t-secondary" style="margin:0">Paying here puts the date on the last day of ${monthName(lastMonth)}, so it counts in that month.</p>
    </section>` : ''}

    <section class="p-section">
      <h2>Monthly payments · ${monthName(month)}${money.stillToPay ? html` · <span class="num p-delta--minus">−${azn(money.stillToPay)} left</span>` : ''}</h2>
      ${payroll.length === 0
        ? emptyState('No monthly payments yet', 'Add what you pay every month: rent, utilities, internet, salaries.')
        : paymentsTable(payroll, payDate, d.today, month, d.isCurrentMonth)}
      ${isNextMonth ? html`<p class="t-footnote t-secondary" style="margin:0">Paying ahead: the payment is dated ${payDate}, so it counts in ${monthName(month)}.</p>` : ''}
      ${d.isCurrentMonth ? addPaymentForm() : ''}
      <p class="t-footnote t-secondary" style="margin:0">Only a plan: nothing is money out until you press “Pay”. The payment counts in the month of its date — to pay next month’s rent ahead, open next month with ›. “Edit” changes the amount from this month on — earlier months keep the old amount. “Remove” keeps this month to pay and ends it after.</p>
    </section>

    <section class="p-section">
      <h2>New expense</h2>
      ${expenseForm(d.today, d.choices)}
      ${typesEditor(d.types)}
    </section>

    <section class="p-section">
      <h2>${monthName(money.month)} · <span class="num">${azn(money.moneyOut)}</span></h2>
      ${list.length === 0
        ? emptyState('No expenses this month', 'Expenses, salary and bill payments and POS cash outs will be listed here.')
        : expenseTable(list)}
    </section>`,
  });
}

/** "2026-10" → "2026-10-31" */
function lastDay(month: string): string {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
}

/** ("2026-01", -1) → "2025-12" */
function shiftMonthText(month: string, delta: number): string {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/** Salaries and bills: amount, paid, left · Pay (amount, date, cash / bank) · Edit (only for this month) */
function paymentsTable(rows: PayrollPerson[], payDate: string, today: string, month: string, canEdit: boolean): SafeHtml {
  return html`
  <div class="p-table-wrap">
    <table class="p-table p-table--compact">
      <thead><tr><th>What</th><th>Type</th><th class="r">Per month</th><th class="r">Paid</th><th class="r">Left</th><th>Pay</th>${canEdit ? html`<th></th>` : ''}</tr></thead>
      <tbody>
        ${rows.map((p) => html`
        <tr class="${p.active ? '' : 'is-muted'}">
          <td class="t-headline">${p.name}${p.ends ? html` <span class="p-badge p-badge--danger">Last month</span>` : ''}</td>
          <td><span class="p-badge">${kindText(p)}</span></td>
          <td class="r num">${azn(p.monthly)}</td>
          <td class="r num t-secondary">${p.paid ? azn(p.paid) : '—'}</td>
          <td class="r num ${p.left ? 'p-delta--minus' : 'p-delta--plus'}">${p.left ? `−${azn(p.left)}` : p.paid ? '✓ Paid' : '—'}</td>
          <td>
            ${p.active ? html`
            <form class="p-inline" method="post" action="/admin/salaries/${p.id}/pay">
              <input type="hidden" name="back" value="${month}">
              <input class="p-input p-input--sm num p-qty" name="amount" value="${p.left ? money2(p.left) : ''}" inputmode="decimal" placeholder="0.00" aria-label="Amount for ${p.name}" required>
              <input class="p-input p-input--sm num" type="date" name="date" value="${payDate}" max="${lastDay(shiftMonthText(today.slice(0, 7), 1))}" aria-label="Date paid" required style="width:auto">
              <select class="p-select p-input--sm" name="paid_from" aria-label="Paid from"><option value="cash">Cash</option><option value="bank">Bank</option></select>
              <button class="p-btn p-btn--filled p-btn--sm">Pay</button>
            </form>` : html`<span class="t-footnote t-secondary">Removed from the list</span>`}
          </td>
          ${canEdit ? html`
          <td>
            ${p.active ? html`
            <details>
              <summary class="p-btn p-btn--tinted p-btn--sm">Edit</summary>
              <form class="p-inline" method="post" action="/admin/salaries/${p.id}" style="margin-top:var(--s2)">
                <input class="p-input p-input--sm" name="name" value="${p.name}" aria-label="Name" required>
                <input class="p-input p-input--sm num p-qty" name="monthly" value="${money2(p.monthly)}" inputmode="decimal" aria-label="Amount per month">
                <button class="p-btn p-btn--filled p-btn--sm">Save</button>
              </form>
              ${p.ends ? html`<p class="t-footnote t-secondary">Ends after this month. Save to keep it going.</p>` : html`
              <form method="post" action="/admin/salaries/${p.id}/remove" data-ask="Take ${p.name} off the monthly payments after this month? This month stays to pay; payments already made stay.">
                <button class="p-btn p-btn--plain p-btn--sm p-btn--danger-text">Remove from list</button>
              </form>`}
            </details>` : ''}
          </td>` : ''}
        </tr>`)}
      </tbody>
    </table>
  </div>`;
}

/** + Add: Bill or Salary, name, amount per month */
function addPaymentForm(): SafeHtml {
  return html`
  <form class="p-inline" method="post" action="/admin/salaries" style="flex-wrap:wrap">
    <select class="p-select" name="kind" aria-label="Type" style="max-width:140px"><option value="bill">Bill</option><option value="salary">Salary</option></select>
    <input class="p-input" name="name" placeholder="e.g. Rent · Utilities · Aysel" aria-label="Name" required style="max-width:260px">
    <input class="p-input num" name="monthly" inputmode="decimal" placeholder="Per month, ₼" aria-label="Amount per month" required style="max-width:180px">
    <button class="p-btn p-btn--tinted">+ Add</button>
  </form>`;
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
      <span class="t-footnote t-secondary">Still to pay</span>
      <span class="p-stat__value num ${m.stillToPay ? 'p-delta--minus' : 'p-delta--plus'}">${m.stillToPay ? `−${azn(m.stillToPay)}` : 'All paid'}</span>
      <a class="t-footnote p-link" href="/admin/expenses?month=${m.month}">Salaries and bills ›</a>
    </div>
    <div class="p-stat">
      <span class="t-footnote t-secondary">Left this month</span>
      <span class="p-stat__value num ${m.left < 0 ? 'p-delta--minus' : 'p-delta--plus'}">${m.left < 0 ? '−' : ''}${azn(Math.abs(m.left))}</span>
      <span class="t-footnote t-secondary">Money in − money out${m.drawer ? ` ${m.drawer < 0 ? '−' : '+'} ${azn(Math.abs(m.drawer))} drawer ${m.drawer < 0 ? 'missing' : 'extra'}` : ''}</span>
    </div>
    <div class="p-stat">
      <span class="t-footnote t-secondary">Owed to suppliers</span>
      <span class="p-stat__value num ${m.owedToSuppliers ? 'p-delta--minus' : ''}">${azn(m.owedToSuppliers)}</span>
      <a class="t-footnote p-link" href="/admin/suppliers">Suppliers ›</a>
    </div>
  </div>`;
}

/** Amount · what for (chips) · note · cash or bank · date */
function expenseForm(today: string, choices: { id: string; label: string }[]): SafeHtml {
  return html`
  <form class="p-form" method="post" action="/admin/expenses" style="max-width:720px">
    <div class="p-choices" role="radiogroup" aria-label="What for">
      ${choices.map((c, i) => html`
      <label class="p-choice"><input type="radio" name="category" value="${c.id}" ${i === 0 ? 'checked' : ''}><span>${c.label}</span></label>`)}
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

/** Your own expense types: remove (×) or add a new one */
function typesEditor(types: ExpenseType[]): SafeHtml {
  return html`
  <div class="p-inline" style="flex-wrap:wrap">
    <span class="t-footnote t-secondary">Your types:</span>
    ${types.length === 0 ? html`<span class="t-footnote t-secondary">none yet</span>` : ''}
    ${types.map((t) => html`
    <form class="p-inline" method="post" action="/admin/expense-types/${t.id}/remove" data-ask="Remove the type “${t.name}”? Expenses already written keep it.">
      <span class="p-badge">${t.name}</span>
      <button class="p-btn p-btn--plain p-btn--sm p-btn--danger-text" aria-label="Remove ${t.name}">×</button>
    </form>`)}
    <form class="p-inline" method="post" action="/admin/expense-types">
      <input class="p-input p-input--sm" name="name" placeholder="New type, e.g. Cleaning" aria-label="New expense type" required maxlength="40" style="max-width:220px">
      <button class="p-btn p-btn--tinted p-btn--sm">+ Add type</button>
    </form>
  </div>`;
}

/** The full list of salaries and bills: per month, paid this month, left — change, remove, add. */
function monthlyList(payroll: PayrollPerson[]): SafeHtml {
  return html`
  ${payroll.length === 0 ? emptyState('No monthly payments yet', 'Add what you pay every month: rent, utilities, internet, salaries.') : html`
  <div class="p-table-wrap">
    <table class="p-table p-table--compact">
      <thead><tr><th>What</th><th>Type</th><th class="r">Per month</th><th class="r">Paid this month</th><th class="r">Left</th></tr></thead>
      <tbody>
        ${payroll.map((p) => html`
        <tr class="${p.active ? '' : 'is-muted'}">
          <td>
            <details>
              <summary class="t-headline" style="cursor:pointer">${p.name}</summary>
              <form class="p-inline" method="post" action="/admin/salaries/${p.id}" style="margin-top:var(--s2)">
                <input class="p-input p-input--sm" name="name" value="${p.name}" aria-label="Name" required>
                <input class="p-input p-input--sm num p-qty" name="monthly" value="${money2(p.monthly)}" inputmode="decimal" aria-label="Per month">
                <button class="p-btn p-btn--tinted p-btn--sm">Save</button>
              </form>
              ${p.ends ? html`<p class="t-footnote t-secondary">Ends after this month. Save to keep it going.</p>` : html`
              <form method="post" action="/admin/salaries/${p.id}/remove" data-ask="Take ${p.name} off the monthly payments after this month? This month stays to pay; payments already made stay.">
                <button class="p-btn p-btn--plain p-btn--sm p-btn--danger-text">Remove from list</button>
              </form>`}
            </details>
          </td>
          <td><span class="p-badge">${kindText(p)}</span></td>
          <td class="r num">${azn(p.monthly)}</td>
          <td class="r num">${p.paid ? azn(p.paid) : '—'}</td>
          <td class="r num ${p.left ? 'p-delta--minus' : 'p-delta--plus'}">${!p.active ? '—' : p.left ? `−${azn(p.left)}` : 'Paid'}</td>
        </tr>`)}
      </tbody>
    </table>
  </div>`}
  <form class="p-inline" method="post" action="/admin/salaries" style="flex-wrap:wrap">
    <select class="p-select" name="kind" aria-label="Type" style="max-width:140px"><option value="bill">Bill</option><option value="salary">Salary</option></select>
    <input class="p-input" name="name" placeholder="e.g. Rent · Utilities · Aysel" aria-label="Name" required style="max-width:260px">
    <input class="p-input num" name="monthly" inputmode="decimal" placeholder="Per month, ₼" aria-label="Amount per month" required style="max-width:180px">
    <button class="p-btn p-btn--tinted">+ Add</button>
  </form>
  <p class="t-footnote t-secondary" style="margin:0">Things you pay every month. Each month they start as “to pay”; when you press “Pay” it becomes an expense on that day. Click a name to change it.</p>`;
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

/** "Cash", "Bank" or "POS drawer" */
export function paidFromText(e: { paid_from: string | null }): string {
  return e.paid_from === 'drawer' ? 'POS drawer' : e.paid_from === 'bank' ? 'Bank' : 'Cash';
}

function expenseTable(list: Expense[]): SafeHtml {
  return html`
  <div class="p-table-wrap">
    <table class="p-table p-table--compact">
      <thead><tr><th>Date</th><th>What for</th><th>Note</th><th>Paid</th><th class="r">Amount</th><th></th></tr></thead>
      <tbody>
        ${list.map((e) => html`
        <tr id="expense-${e.id}">
          <td class="num p-nowrap">${e.date.slice(8, 10)}.${e.date.slice(5, 7)}</td>
          <td><span class="p-badge">${categoryLabel(e.category)}</span></td>
          <td>
            ${e.supplier_name ? html`<a class="p-link" href="/admin/suppliers/${e.supplier_id}">${e.supplier_name}</a>${e.note ? ' · ' : ''}` : ''}
            ${e.person_name ? html`<strong>${e.person_name}</strong>${e.note ? ' · ' : ''}` : ''}${e.note}
            <div class="t-footnote t-secondary">by ${e.created_by_name ?? '—'}</div>
          </td>
          <td class="t-secondary p-nowrap">${paidFromText(e)}
            ${e.paid_from === 'cash' || e.paid_from === 'bank' ? html`
            <form method="post" action="/admin/expenses/${e.id}/switch" data-ask="Change this expense to ${e.paid_from === 'cash' ? 'bank' : 'cash'}?">
              <button class="p-btn p-btn--plain p-btn--sm" title="Booked on the wrong side? Switch it">→ ${e.paid_from === 'cash' ? 'Bank' : 'Cash'}</button>
            </form>` : ''}</td>
          <td class="r num t-headline">${azn(e.amount)}</td>
          <td class="r">
            <form method="post" action="/admin/expenses/${e.id}/remove" data-ask="Delete this expense of ${azn(e.amount)}? Use it only for a mistake.${e.paid_from === 'drawer' ? ' It was taken from the POS drawer: its shift’s expected cash goes up by it.' : ''}">
              <button class="p-btn p-btn--plain p-btn--sm p-btn--danger-text">Delete</button>
            </form>
          </td>
        </tr>`)}
      </tbody>
    </table>
  </div>`;
}
