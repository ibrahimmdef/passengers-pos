// ─────────────────────────────────────────────────────────────
// ERP SCREEN: STAFF USE  (address: /admin/staff?month=2026-11)
//
// Shows what went to staff in a month: day by day (what, who, cost), then per product.
// Not a sale. Its cost (at purchase prices) is a loss in the profit.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, statCard, emptyState } from './layout.ts';
import { azn } from '../../logic/money.ts';
import type { StaffUsage, StaffIngredientRow, StaffDay } from '../../logic/reports.ts';
import { formatQty } from '../../logic/units.ts';
import { monthName, monthSwitcher } from './month.ts';


const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface StaffData extends StaffUsage {
  /** Ingredients used by staff (from recipes) */
  ingredients: StaffIngredientRow[];
  /** Day by day, newest first */
  days: StaffDay[];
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
    subtitle: `${monthName(month)} · From the Staff table. Not a sale — its cost is a loss in the profit.`,
    actions: monthSwitcher('/admin/staff', data),
    body: html`
    <div class="p-stats">
      ${statCard('Items used', String(totals.qty), perDay)}
      ${statCard('Staff orders', String(totals.orders), `on ${totals.days} ${totals.days === 1 ? 'day' : 'days'}`)}
      ${statCard('Menu value', azn(totals.menu_value), 'At menu prices, for reference only')}
      ${statCard('Cost to us', azn(totals.cost), 'At purchase prices · a loss in the profit')}
    </div>

    ${data.days.length ? html`
    <section class="p-section">
      <h2>Day by day</h2>
      <div class="p-table-wrap">
        <table class="p-table p-table--compact">
          <thead><tr>
            <th>Day</th><th>What</th><th>Who</th><th class="r">Orders</th><th class="r">Items</th><th class="r">Menu value</th><th class="r">Cost to us</th>
          </tr></thead>
          <tbody>
            ${data.days.map((d) => html`
            <tr>
              <td class="t-headline p-nowrap"><a class="p-link" href="/admin/sales?date=${d.date}">${WEEKDAYS[new Date(`${d.date}T12:00:00Z`).getUTCDay()]} <span class="t-footnote t-secondary num">${d.date.slice(8, 10)}.${d.date.slice(5, 7)}</span></a></td>
              <td>${d.items}</td>
              <td class="t-secondary">${d.people}</td>
              <td class="r">${d.orders}</td>
              <td class="r">${d.qty}</td>
              <td class="r t-secondary">${azn(d.menu_value)}</td>
              <td class="r"><span class="p-delta--minus">−${azn(d.cost)}</span></td>
            </tr>`)}
            <tr class="p-table__total">
              <td class="t-headline" colspan="3">${monthName(month)}</td>
              <td class="r">${totals.orders}</td>
              <td class="r">${totals.qty}</td>
              <td class="r">${azn(totals.menu_value)}</td>
              <td class="r"><span class="p-delta--minus">−${azn(totals.cost)}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="t-footnote t-secondary" style="margin:0">Tap a day to see each staff order on the Sales page. “Who” is the person who recorded it on the Staff table.</p>
    </section>

    <h2>By product</h2>` : ''}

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

