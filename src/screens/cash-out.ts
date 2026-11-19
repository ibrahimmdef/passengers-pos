// ─────────────────────────────────────────────────────────────
// POS SHEET: CASH OUT  (opens from the "Cash out" button in the top bar)
//
// Cash taken from the drawer to buy something (milk ran out …).
// Amount + what for + a short note. It lowers the cash expected
// in the drawer at closing and shows up in ERP → Expenses.
// Below the form: this shift's cash outs (a mistake can be removed).
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import { azn } from '../logic/money.ts';
import { categoryLabel, type Expense } from '../logic/expenses.ts';

/** choices: Market, Repairs, Extra, Other + your own expense types */
export function cashOutSheet(list: Expense[], choices: { id: string; label: string }[]): SafeHtml {
  const total = list.reduce((sum, e) => sum + e.amount, 0);
  return html`
<div class="p-sheet-backdrop" data-close></div>
<div class="p-sheet" role="dialog" aria-modal="true" aria-label="Cash out">
  <div class="p-pay__head">
    <h2 class="t-title2">Cash out</h2>
    <button type="button" class="p-btn p-btn--plain" data-close>Close</button>
  </div>
  <p class="t-subhead t-secondary" style="margin:0">Money taken from the drawer to pay for something. It is subtracted from the cash expected at closing.</p>

  <form class="p-form" method="post" action="/pos/cash-out" style="max-width:none">
    <div class="p-field">
      <label for="co-amount">Amount (₼)</label>
      <input class="p-input num p-input--xl" id="co-amount" name="amount" inputmode="decimal" placeholder="0.00" required autofocus>
    </div>
    <div class="p-field">
      <span>What for</span>
      <div class="p-choices">
        ${choices.map((c, i) => html`
        <label class="p-choice"><input type="radio" name="category" value="${c.id}" ${i === 0 ? 'checked' : ''}><span>${c.label}</span></label>`)}
      </div>
    </div>
    <div class="p-field">
      <label for="co-note">Note</label>
      <input class="p-input" id="co-note" name="note" placeholder="e.g. Milk 5 L" required maxlength="120">
    </div>
    <button class="p-btn p-btn--filled p-btn--lg p-btn--block">Take from the drawer</button>
  </form>

  ${list.length ? html`
  <section class="p-section" style="gap:var(--s2)">
    <h3 class="t-headline" style="margin:0">This shift · <span class="num">${azn(total)}</span></h3>
    <ul class="p-list">
      ${list.map((e) => html`
      <li class="p-row">
        <div class="p-row__main">
          <span class="t-body">${e.note || categoryLabel(e.category)}</span>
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
