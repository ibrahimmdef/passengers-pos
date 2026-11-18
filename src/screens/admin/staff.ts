// ─────────────────────────────────────────────────────────────
// ERP SCREEN: STAFF USE  (address: /admin/staff?month=2026-11)
//
// Shows how many products went to staff in a month.
// Not sales or profit — only quantities and value at menu prices.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, statCard, emptyState } from './layout.ts';
import { azn } from '../../logic/money.ts';
import type { StaffUsage, StaffIngredientRow } from '../../logic/reports.ts';
import { formatQty } from '../../logic/units.ts';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-11" → "November 2026" */
function monthName(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

interface StaffData extends StaffUsage {
  /** Ingredients used by staff (from recipes) */
  ingredients: StaffIngredientRow[];
  previousMonth: string;
  nextMonth: string;
  isCurrentMonth: boolean;
}

export function staffScreen(data: StaffData): SafeHtml {
  const { month, products, totals } = data;
  const biggestQty = Math.max(1, ...products.map((p) => p.qty));
  const perDay = totals.days ? `${(totals.qty / totals.days).toFixed(1)} per working day` : 'No staff use yet';

  return adminPage({
    title: 'Staff use',
    section: 'staff',
    subtitle: `${monthName(month)} · From the Staff table. Taken from stock only — not counted as sales or profit.`,
    actions: monthSwitcher(data),
    body: html`
    <div class="p-stats">
      ${statCard('Items used', String(totals.qty), perDay)}
      ${statCard('Staff orders', String(totals.orders), `on ${totals.days} ${totals.days === 1 ? 'day' : 'days'}`)}
      ${statCard('Menu value', azn(totals.menu_value), 'At menu prices, for reference only')}
      ${statCard('Cost to us', azn(totals.cost), 'At purchase prices · not in profit')}
    </div>

    ${products.length === 0
      ? emptyState(`No staff use in ${monthName(month)}`, 'Items recorded on the Staff table will show up here.')
      : html`
    <div class="p-table-wrap">
      <table class="p-table">
        <thead><tr>
          <th>Product</th><th>Category</th><th class="r">Qty</th>
          <th class="p-table__bar-col" aria-hidden="true"></th><th class="r">Menu value</th>
        </tr></thead>
        <tbody>
          ${products.map((p) => html`
          <tr>
            <td class="t-headline">${p.name}</td>
            <td class="t-secondary">${p.category}</td>
            <td class="r">${p.qty}</td>
            <td class="p-table__bar-col"><span class="p-bar" style="--w:${Math.round((p.qty / biggestQty) * 100)}%"></span></td>
            <td class="r t-secondary">${azn(p.menu_value)}</td>
          </tr>`)}
        </tbody>
      </table>
    </div>`}

    ${data.ingredients.length ? html`
    <section class="p-section">
      <h2>Ingredients used by staff</h2>
      <ul class="p-list" style="max-width:520px">
        ${data.ingredients.map((i) => html`
        <li class="p-row">
          <div class="p-row__main"><span class="t-headline">${i.name}</span></div>
          <span class="p-row__end num">${formatQty(i.qty, i.unit)}</span>
        </li>`)}
      </ul>
    </section>` : ''}`,
  });
}

function monthSwitcher({ month, previousMonth, nextMonth, isCurrentMonth }: StaffData): SafeHtml {
  return html`
  <nav class="p-month" aria-label="Month">
    <a class="p-btn p-btn--tinted" href="/admin/staff?month=${previousMonth}" aria-label="Previous month">‹</a>
    <span class="t-headline">${monthName(month)}</span>
    ${isCurrentMonth
      ? html`<span class="p-btn p-btn--tinted" aria-disabled="true">›</span>`
      : html`<a class="p-btn p-btn--tinted" href="/admin/staff?month=${nextMonth}" aria-label="Next month">›</a>`}
  </nav>`;
}
