// ─────────────────────────────────────────────────────────────
// ERP SCREEN: DASHBOARD  (address: /admin)
//   Today's sales, order count, average order, cash/card,
//   a 7-day chart, top sellers, low stock.
//   Staff use is NOT here — it is not a sale.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, statCard, emptyState } from './layout.ts';
import { azn } from '../../logic/money.ts';
import type { SalesSummary, DaySales, TopProduct } from '../../logic/reports.ts';
import type { StockItem } from '../../logic/stock.ts';
import type { Ingredient } from '../../logic/ingredients.ts';
import { stockBadge } from './ingredients.ts';

interface DashboardData {
  today: SalesSummary;
  week: DaySales[];
  top: TopProduct[];
  lowStock: StockItem[];
  lowIngredients: Ingredient[];
  openTables: number;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function dashboardScreen({ today, week, top, lowStock, lowIngredients, openTables }: DashboardData): SafeHtml {
  const weekTotal = week.reduce((sum, d) => sum + d.revenue, 0);

  return adminPage({
    title: 'Dashboard',
    section: 'dashboard',
    subtitle: 'Paid orders only. Staff use is not included in sales or profit.',
    body: html`
    <div class="p-stats">
      ${statCard('Sales today', azn(today.revenue), `${today.orders} ${today.orders === 1 ? 'order' : 'orders'} · avg ${azn(today.average)}`)}
      ${statCard('Gross profit', azn(today.profit), profitNote(today))}
      ${statCard('Cash · Card', `${azn(today.cash)}`, `Card ${azn(today.card)}`)}
      ${statCard('Open tables', String(openTables), openTables ? 'Not paid yet' : 'All tables free')}
    </div>

    <section class="p-section">
      <h2>Last 7 days · <span class="num">${azn(weekTotal)}</span></h2>
      ${weekChart(week)}
    </section>

    <div class="p-two-col">
      <section class="p-section">
        <h2>Top sellers today</h2>
        ${top.length === 0
          ? emptyState('No sales yet today', 'Paid orders will show up here.')
          : html`
        <ul class="p-list">
          ${top.map((p) => html`
          <li class="p-row">
            <div class="p-row__main">
              <span class="t-headline">${p.name}</span>
              <span class="t-footnote t-secondary num">${p.qty} sold · profit ${azn(p.profit)}</span>
            </div>
            <span class="p-row__end num">${azn(p.revenue)}</span>
          </li>`)}
        </ul>`}
      </section>

      <section class="p-section">
        <h2>Low stock</h2>
        ${lowStock.length === 0 && lowIngredients.length === 0
          ? emptyState('Stock is fine', 'Ingredients and counted items that run low show up here.')
          : html`
        <ul class="p-list">
          ${lowIngredients.map((i) => html`
          <li class="p-row">
            <div class="p-row__main"><span class="t-headline">${i.name}</span><span class="t-footnote t-secondary">Ingredient</span></div>
            ${stockBadge(i)}
          </li>`)}
          ${lowStock.map((p) => html`
          <li class="p-row">
            <div class="p-row__main"><span class="t-headline">${p.name}</span><span class="t-footnote t-secondary">${p.category}</span></div>
            <span class="p-badge ${p.stock_qty <= 0 ? 'p-badge--danger' : 'p-badge--wait'} num">${p.stock_qty <= 0 ? 'Sold out' : `${p.stock_qty} left`}</span>
          </li>`)}
        </ul>
        <div class="p-inline">
          ${lowIngredients.length ? html`<a class="p-btn p-btn--tinted p-btn--sm" href="/admin/ingredients">Ingredients</a>` : ''}
          ${lowStock.length ? html`<a class="p-btn p-btn--tinted p-btn--sm" href="/admin/stock">Counted items</a>` : ''}
        </div>`}
      </section>
    </div>`,
  });
}

/** "84% margin · cost 7.80 ₼" — or a warning when some sold items had no cost set. */
export function profitNote(s: SalesSummary): string {
  if (!s.revenue) return 'Sales minus cost of goods';
  const margin = Math.round((s.profit / s.revenue) * 100);
  const warn = s.itemsWithoutCost ? ` · ${s.itemsWithoutCost} ${s.itemsWithoutCost === 1 ? 'item' : 'items'} without cost` : '';
  return `${margin}% margin · cost ${azn(s.cost)}${warn}`;
}

/** Simple 7-column chart: one column per day, today last. */
function weekChart(week: DaySales[]): SafeHtml {
  const max = Math.max(1, ...week.map((d) => d.revenue));
  return html`
  <div class="p-bars" role="img" aria-label="Sales for the last 7 days">
    ${week.map((d, i) => {
      const weekday = WEEKDAYS[new Date(`${d.date}T12:00:00Z`).getUTCDay()];
      const isToday = i === week.length - 1;
      return html`
      <div class="p-bars__col ${isToday ? 'is-today' : ''}">
        <span class="p-bars__bar" style="--h:${Math.round((d.revenue / max) * 100)}%"></span>
        <span class="p-bars__value num">${d.revenue ? azn(d.revenue).replace(' ₼', '') : '—'}</span>
        <span class="p-bars__day">${isToday ? 'Today' : weekday}</span>
      </div>`;
    })}
  </div>`;
}
