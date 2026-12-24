// ─────────────────────────────────────────────────────────────
// ERP SCREEN: USAGE & STOCK HISTORY   /admin/usage?month=2026-11&date=2026-11-19
//   1) Usage of the month, per ingredient and counted item:
//      at start + received − sold − staff − waste ± count = at end.
//      "By recipe" is what the recipes say was used; "Over recipe" is what went
//      on top of that (waste + missing at the count). Loss ₼ is its value.
//   2) Stock on a day: what was in stock at the end of any working day and its value
//      (with the cost of that day).
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, statCard, emptyState, searchBox, searchNone } from './layout.ts';
import { monthName, monthSwitcher } from './month.ts';
import { azn } from '../../logic/money.ts';
import { formatQty, type Unit } from '../../logic/units.ts';
import type { UsageRow, StockOnDay } from '../../logic/usage.ts';

interface UsageData {
  month: string;
  previousMonth: string;
  nextMonth: string;
  isCurrentMonth: boolean;
  rows: UsageRow[];
  /** Value of the stock the day before the month / at the end of it (or today) */
  valueAtStart: number;
  valueAtEnd: number;
  /** Chosen day for "Stock on a day" */
  date: string;
  today: string;
  stock: StockOnDay[];
}

const dash = html`<span class="t-secondary">—</span>`;
const qty = (n: number, unit: string) => (n ? formatQty(n, unit as Unit) : dash);

export function usageScreen(d: UsageData): SafeHtml {
  const loss = d.rows.reduce((t, r) => t + r.loss, 0);
  const over = d.rows.filter((r) => r.overRecipe > 0);
  const stockTotal = d.stock.reduce((t, r) => t + r.value, 0);
  return adminPage({
    title: 'Usage & stock history',
    section: 'usage',
    subtitle: `${monthName(d.month)}${d.isCurrentMonth ? ' · so far' : ''} · what was used, by recipe and for real`,
    actions: monthSwitcher('/admin/usage', d),
    body: html`
    <div class="p-stats">
      ${statCard('Stock at start', azn(d.valueAtStart), `Value on the 1st of ${monthName(d.month)}`)}
      ${statCard(d.isCurrentMonth ? 'Stock now' : 'Stock at end', azn(d.valueAtEnd), d.isCurrentMonth ? 'Value today' : 'Value on the last day')}
      <div class="p-stat">
        <span class="t-footnote t-secondary">Used over recipe</span>
        <span class="p-stat__value num ${loss > 0 ? 'p-delta--minus' : ''}">${loss > 0 ? `−${azn(loss)}` : azn(Math.abs(loss))}</span>
        <span class="t-footnote t-secondary">${over.length ? `${over.length} ${over.length === 1 ? 'item' : 'items'}: waste and missing at the count` : 'Nothing over the recipes'}</span>
      </div>
    </div>

    <section class="p-section">
      <div class="p-inline" style="justify-content:space-between">
        <h2>Usage · ${monthName(d.month)}</h2>
        ${searchBox('Search items', d.rows.length)}
      </div>
      ${d.rows.length === 0 ? emptyState('No stock items', 'Ingredients and counted items will show up here.') : html`
      <div class="p-table-wrap" data-find-group>
        <table class="p-table p-table--compact">
          <thead><tr>
            <th>Item</th><th class="r">At start</th><th class="r">Received</th><th class="r">Sold</th><th class="r">Staff</th>
            <th class="r">By recipe</th><th class="r">Waste</th><th class="r">Count ±</th><th class="r">At end</th>
            <th class="r">Over recipe</th><th class="r">Loss</th>
          </tr></thead>
          <tbody>
            ${d.rows.map((r) => html`
            <tr data-find="${r.name}">
              <td class="t-headline"><a class="p-link" href="${r.kind === 'ingredient' ? `/admin/ingredients/${r.id}` : `/admin/stock/${r.id}`}">${r.name}</a></td>
              <td class="r num t-secondary">${qty(r.atStart, r.unit)}</td>
              <td class="r num">${r.received ? `+${formatQty(r.received, r.unit as Unit)}` : dash}</td>
              <td class="r num">${qty(r.sold, r.unit)}</td>
              <td class="r num">${qty(r.staff, r.unit)}</td>
              <td class="r num t-headline">${qty(r.byRecipe, r.unit)}</td>
              <td class="r num">${r.waste ? html`<span class="p-delta--minus">${formatQty(r.waste, r.unit as Unit)}</span>` : dash}</td>
              <td class="r num">${r.counted ? html`<span class="${r.counted < 0 ? 'p-delta--minus' : 'p-delta--plus'}">${r.counted > 0 ? '+' : ''}${formatQty(r.counted, r.unit as Unit)}</span>` : dash}</td>
              <td class="r num ${r.atEnd < 0 ? 'p-delta--minus' : ''}">${formatQty(r.atEnd, r.unit as Unit)}</td>
              <td class="r num p-nowrap">${r.overRecipe > 0
                ? html`<span class="p-delta--minus">${formatQty(r.overRecipe, r.unit as Unit)}</span>${r.byRecipe ? html` <span class="t-footnote t-secondary">${Math.round((r.overRecipe / r.byRecipe) * 100)}%</span>` : ''}`
                : r.overRecipe < 0 ? html`<span class="p-delta--plus">${formatQty(r.overRecipe, r.unit as Unit)}</span>` : dash}</td>
              <td class="r num">${r.loss > 0 ? html`<span class="p-delta--minus">−${azn(r.loss)}</span>` : r.loss < 0 ? html`<span class="p-delta--plus">+${azn(-r.loss)}</span>` : dash}</td>
            </tr>`)}
          </tbody>
        </table>
      </div>
      ${searchNone}
      <p class="t-footnote t-secondary">At start + Received − Sold − Staff − Waste ± Count = At end. “By recipe” = what the recipes say was used (sold + staff). “Over recipe” = what went on top: waste and what the count found missing (green = the count found more). A big % means a recipe is not followed, or something goes missing — check the recipe or count again.</p>`}
    </section>

    <section class="p-section">
      <h2>Stock on a day</h2>
      <form class="p-inline" method="get" action="/admin/usage">
        <input type="hidden" name="month" value="${d.month}">
        <input class="p-input num" type="date" name="date" value="${d.date}" max="${d.today}" aria-label="Day" style="width:auto">
        <button class="p-btn p-btn--tinted">Show</button>
        <span class="t-headline num">Total ${azn(stockTotal)}</span>
      </form>
      <div class="p-table-wrap">
        <table class="p-table p-table--compact">
          <thead><tr><th>Item</th><th class="r">In stock</th><th class="r">Cost that day</th><th class="r">Value</th></tr></thead>
          <tbody>
            ${d.stock.map((r) => html`
            <tr>
              <td>${r.name}</td>
              <td class="r num ${r.qty < 0 ? 'p-delta--minus' : ''}">${formatQty(r.qty, r.unit as Unit)}</td>
              <td class="r num t-secondary">${r.kind === 'ingredient' ? `${azn(r.cost)} / ${r.unit === 'pcs' ? '1000 pcs' : r.unit === 'g' ? 'kg' : 'L'}` : `${azn(r.cost)} / pc`}</td>
              <td class="r num">${r.value ? azn(r.value) : dash}</td>
            </tr>`)}
            <tr class="p-table__total"><td colspan="3">Total · end of ${d.date}</td><td class="r num">${azn(stockTotal)}</td></tr>
          </tbody>
        </table>
      </div>
      <p class="t-footnote t-secondary">What was in stock at the end of that working day (it ends at 02:00), worked out from every delivery, sale, waste and count. Value uses the cost of that day.</p>
    </section>`,
  });
}
