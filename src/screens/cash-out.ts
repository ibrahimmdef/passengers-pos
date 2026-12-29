// ─────────────────────────────────────────────────────────────
// POS SHEET: CASH OUT  (opens from the "Cash out" button in the top bar)
//
// Cash taken from the drawer: a purchase, a salary or a supplier.
// Amount + what for + a short note. "Salary" asks who got it, "Supplier"
// asks which one (public/js/pos.js → initCashOut shows the right part).
// It lowers the cash expected in the drawer at closing and shows up in ERP → Expenses.
// Below the form: this shift's cash outs (a mistake can be removed).
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import { azn } from '../logic/money.ts';
import { categoryLabel, expenseText, type Expense, type Payee } from '../logic/expenses.ts';

export interface CashOutView {
  /** Cash outs of this shift */
  list: Expense[];
  /** Market, Repairs, Extra, Other + your own expense types */
  choices: { id: string; label: string }[];
  /** Who can get a salary */
  people: Payee[];
  suppliers: Payee[];
}

/** "Who got it?" / "Which supplier?" — switched off until its type is chosen */
const payeeChoice = (forType: string, title: string, list: Payee[]): SafeHtml => html`
    <fieldset class="p-field p-fieldset" data-for="${forType}" hidden disabled>
      <legend>${title}</legend>
      <div class="p-choices">
        ${list.map((p) => html`
        <label class="p-choice"><input type="radio" name="payee" value="${p.id}" required><span>${p.label}</span></label>`)}
      </div>
    </fieldset>`;

/** The form itself — on the POS sheet and in the ERP (a forgotten cash out of a closed shift) */
export function cashOutForm(action: string, button: string, { choices, people, suppliers }: Omit<CashOutView, 'list'>): SafeHtml {
  const types = [
    ...choices,
    ...(people.length ? [{ id: 'salaries', label: 'Salary' }] : []),
    ...(suppliers.length ? [{ id: 'suppliers', label: 'Supplier' }] : []),
  ];
  return html`
  <form class="p-form" method="post" action="${action}" data-cash-out>
    <div class="p-field">
      <label for="co-amount">Amount (₼)</label>
      <input class="p-input num p-input--xl" id="co-amount" name="amount" inputmode="decimal" placeholder="0.00" required autofocus>
    </div>
    <div class="p-field">
      <span>What for</span>
      <div class="p-choices">
        ${types.map((c, i) => html`
        <label class="p-choice"><input type="radio" name="category" value="${c.id}" ${i === 0 ? 'checked' : ''}><span>${c.label}</span></label>`)}
      </div>
      ${suppliers.length ? html`<p class="p-field__hint" style="margin:0">Milk, syrup and other stock? Choose Supplier, not Market.</p>` : ''}
    </div>
    ${payeeChoice('salaries', 'Who got it?', people)}
    ${payeeChoice('suppliers', 'Which supplier?', suppliers)}
    <div class="p-field">
      <label for="co-note">Note <span data-optional hidden>(optional)</span></label>
      <input class="p-input" id="co-note" name="note" placeholder="e.g. Napkins" required maxlength="120">
    </div>
    <button class="p-btn p-btn--filled p-btn--lg p-btn--block">${button}</button>
  </form>`;
}

export function cashOutSheet({ list, choices, people, suppliers }: CashOutView): SafeHtml {
  const total = list.reduce((sum, e) => sum + e.amount, 0);
  return html`
<div class="p-sheet-backdrop" data-close></div>
<div class="p-sheet" role="dialog" aria-modal="true" aria-label="Cash out">
  <div class="p-pay__head">
    <h2 class="t-title2">Cash out</h2>
    <button type="button" class="p-btn p-btn--plain" data-close>Close</button>
  </div>
  <p class="t-subhead t-secondary" style="margin:0">Money taken from the drawer. It is subtracted from the cash expected at closing.</p>

  ${cashOutForm('/pos/cash-out', 'Take from the drawer', { choices, people, suppliers })}

  ${list.length ? html`
  <section class="p-section" style="gap:var(--s2)">
    <h3 class="t-headline" style="margin:0">This shift · <span class="num">${azn(total)}</span></h3>
    <ul class="p-list">
      ${list.map((e) => html`
      <li class="p-row">
        <div class="p-row__main">
          <span class="t-body">${expenseText(e)}</span>
          <span class="t-footnote t-secondary">${categoryLabel(e.category)} · ${e.created_at.slice(11, 16)} · ${e.created_by_name ?? '—'}</span>
        </div>
        <span class="num">${azn(e.amount)}</span>
        <form method="post" action="/pos/cash-out/${e.id}/remove" data-ask="Remove this cash out? Use it only for a mistake.">
          <button class="p-btn p-btn--plain p-btn--sm">Remove</button>
        </form>
      </li>`)}
    </ul>
  </section>` : ''}
</div>`;
}
