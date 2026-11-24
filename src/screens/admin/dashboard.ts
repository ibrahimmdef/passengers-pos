// ─────────────────────────────────────────────────────────────
// ERP SCREEN: DASHBOARD  (address: /admin)
//   Today's sales, order count, average order, cash and card,
//   this month's money in / money out (expenses), a 7-day chart,
//   busy hours, daily profit / loss, top sellers, low stock.
//   Staff use is never a sale; its cost lowers the daily profit.
// ─────────────────────────────────────────────────────────────
import type { BackupView } from '../../logic/backup-status.ts';
import type { DiskView } from '../../logic/disk-health.ts';
import { html, type SafeHtml } from '../html.ts';
import { adminPage, statCard, emptyState } from './layout.ts';
import { azn } from '../../logic/money.ts';
import type { SalesSummary, DaySales, TopProduct, DayByType, DayResult, HourSales } from '../../logic/reports.ts';
import type { StockItem } from '../../logic/stock.ts';
import type { Ingredient } from '../../logic/ingredients.ts';
import { stockBadge } from './ingredients.ts';
import { monthCards } from './expenses.ts';
import { monthName } from './month.ts';
import type { MonthMoney } from '../../logic/expenses.ts';

interface DashboardData {
  today: SalesSummary;
  week: DaySales[];
  top: TopProduct[];
  lowStock: StockItem[];
  lowIngredients: Ingredient[];
  openTables: number;
  byType: DayByType;
  results: DayResult[];
  hours: HourSales[];
  /** Period of the busy-hours chart, in days: 1 = today */
  hoursPeriod: 1 | 7 | 30;
  /** This month (1st → today): money in vs money out */
  month: MonthMoney;
  /** Last backup — a warning is shown only when something is wrong */
  backup: BackupView;
  /** Disk health — a warning is shown only when something is wrong */
  disk: DiskView;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function dashboardScreen({ today, week, top, lowStock, lowIngredients, openTables, byType, results, hours, hoursPeriod, month, backup, disk }: DashboardData): SafeHtml {
  const weekTotal = week.reduce((sum, d) => sum + d.revenue, 0);

  return adminPage({
    title: 'Dashboard',
    section: 'dashboard',
    subtitle: 'Sales are paid orders only. Staff use is not a sale, but its cost lowers the profit.',
    body: html`
    ${disk.problems.length ? html`
    <div class="p-notice" style="display:grid;gap:var(--s2)">
      <span class="t-headline">The disk needs a look</span>
      ${disk.problems.map((p) => html`<span class="t-subhead">${p}</span>`)}
      <a class="p-link t-footnote" href="/admin/settings#backup">Details in Settings ›</a>
    </div>` : ''}
    ${backup.problems.length ? html`
    <div class="p-notice" style="display:grid;gap:var(--s2)">
      <span class="t-headline">Backup needs a look</span>
      ${backup.problems.map((p) => html`<span class="t-subhead">${p}</span>`)}
      <a class="p-link t-footnote" href="/admin/settings#backup">Details in Settings ›</a>
    </div>` : ''}
    <div class="p-stats">
      ${statCard('Sales today', azn(today.revenue), `${today.orders} ${today.orders === 1 ? 'order' : 'orders'} · avg ${azn(today.average)}`)}
      ${statCard('Gross profit', azn(today.profit), profitNote(today))}
      ${statCard('Cash today', azn(today.cash), today.revenue ? `${Math.round((today.cash / today.revenue) * 100)}% of sales` : 'Paid in cash')}
      ${statCard('Card today', azn(today.card), today.revenue ? `${Math.round((today.card / today.revenue) * 100)}% of sales` : 'Paid by card')}
      ${statCard('Open tables', String(openTables), openTables ? 'Not paid yet' : 'All tables free')}
    </div>

    <section class="p-section">
      <div class="p-inline" style="justify-content:space-between">
        <h2>This month · ${monthName(month.month)}</h2>
        <div class="p-inline">
          <a class="p-btn p-btn--tinted p-btn--sm" href="/admin/month">Monthly report ›</a>
          <a class="p-btn p-btn--plain p-btn--sm" href="/admin/expenses">Expenses ›</a>
        </div>
      </div>
      ${monthCards(month)}
      <p class="t-footnote t-secondary" style="margin:0">From the 1st of the month. Money in = paid sales. Money out = every expense written down: POS cash out, rent, bills, salaries, supplier payments.</p>
    </section>

    <section class="p-section">
      <h2>Today by type</h2>
      <div class="p-stats">
        ${statCard('Floor', azn(byType.floor.revenue), `${byType.floor.orders} ${byType.floor.orders === 1 ? 'order' : 'orders'} · profit ${azn(byType.floor.profit)}`)}
        ${statCard('Takeaway', azn(byType.takeaway.revenue), `${byType.takeaway.orders} ${byType.takeaway.orders === 1 ? 'order' : 'orders'} · profit ${azn(byType.takeaway.profit)}`)}
        ${staffCard(byType.staff)}
      </div>
    </section>

    <section class="p-section">
      <h2>Last 7 days · <span class="num">${azn(weekTotal)}</span></h2>
      ${weekChart(week)}
    </section>

    <section class="p-section">
      <div class="p-inline" style="justify-content:space-between">
        <h2>Busy hours</h2>
        <div class="p-seg" role="tablist" aria-label="Period">
          ${([[1, 'Today'], [7, '7 days'], [30, '30 days']] as const).map(([d, label]) => html`
            <a role="tab" class="p-seg__link" aria-selected="${d === hoursPeriod}" href="/admin?hours=${d}">${label}</a>`)}
        </div>
      </div>
      ${hoursChart(hours, hoursPeriod)}
    </section>

    <section class="p-section">
      <h2>Profit by day</h2>
      ${resultsTable(results)}
      <p class="t-footnote t-secondary" style="margin:0">Profit = sales − cost of goods − what staff used − treats for guests (both at cost). Waste, stock counts and expenses are in the <a class="p-link" href="/admin/month">Monthly report</a>.</p>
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

/** Staff card: never a sale, so it shows items and cost instead of revenue. */
function staffCard(staff: DayByType['staff']): SafeHtml {
  return html`
  <div class="p-stat p-stat--staff">
    <span class="t-footnote t-secondary">Staff use · not a sale</span>
    <span class="p-stat__value num">${staff.items} ${staff.items === 1 ? 'item' : 'items'}</span>
    <span class="t-footnote t-secondary num">cost ${azn(staff.cost)} · menu value ${azn(staff.menuValue)}</span>
  </div>`;
}

/** Profit per day: sales − cost of goods − staff use − treats. Green is profit, red a loss. Also used by the monthly report. */
export function resultsTable(days: DayResult[], totalLabel = '7 days', today = days[0]?.date): SafeHtml {
  const money = (q: number) => (q ? azn(q) : '—');
  const minus = (q: number) => (q ? html`<span class="p-delta--minus">−${azn(q)}</span>` : html`<span class="t-secondary">—</span>`);
  const total = days.reduce((t, d) => ({
    revenue: t.revenue + d.revenue, cost: t.cost + d.cost, staffCost: t.staffCost + d.staffCost, treatCost: t.treatCost + d.treatCost, result: t.result + d.result,
  }), { revenue: 0, cost: 0, staffCost: 0, treatCost: 0, result: 0 });
  const resultCell = (q: number, hasActivity: boolean) => !hasActivity
    ? html`<span class="t-secondary">—</span>`
    : q < 0
      ? html`<span class="p-badge p-badge--danger">Loss ${azn(-q)}</span>`
      : html`<span class="p-badge p-badge--ready">${azn(q)}</span>`;

  return html`
  <div class="p-table-wrap">
    <table class="p-table p-table--compact">
      <thead><tr>
        <th>Day</th><th class="r">Sales</th><th class="r">Cost of goods</th><th class="r">Staff use</th><th class="r">Treats</th><th class="r">Profit</th>
      </tr></thead>
      <tbody>
        ${days.map((d) => {
          const active = d.revenue !== 0 || d.staffCost !== 0 || d.treatCost !== 0;
          return html`
        <tr class="${active ? '' : 'is-muted'}">
          <td class="t-headline">${d.date === today ? 'Today' : WEEKDAYS[new Date(`${d.date}T12:00:00Z`).getUTCDay()]} <span class="t-footnote t-secondary num">${d.date.slice(8, 10)}.${d.date.slice(5, 7)}</span></td>
          <td class="r">${money(d.revenue)}</td>
          <td class="r t-secondary">${money(d.cost)}</td>
          <td class="r">${minus(d.staffCost)}</td>
          <td class="r">${minus(d.treatCost)}</td>
          <td class="r">${resultCell(d.result, active)}</td>
        </tr>`;
        })}
        <tr class="p-table__total">
          <td class="t-headline">${totalLabel}</td>
          <td class="r t-headline">${azn(total.revenue)}</td>
          <td class="r">${azn(total.cost)}</td>
          <td class="r">${minus(total.staffCost)}</td>
          <td class="r">${minus(total.treatCost)}</td>
          <td class="r">${resultCell(total.result, total.revenue !== 0 || total.staffCost !== 0)}</td>
        </tr>
      </tbody>
    </table>
  </div>`;
}

/** Sales per hour. Shows the hours from the first to the last sale (at least 08:00–22:00). */
function hoursChart(hours: HourSales[], period: number): SafeHtml {
  const withSales = hours.filter((h) => h.orders > 0);
  if (withSales.length === 0) return emptyState('No sales in this period', 'Busy hours appear after the first paid orders.');
  const from = Math.min(8, ...withSales.map((h) => h.hour));
  const to = Math.max(22, ...withSales.map((h) => h.hour));
  const shown = hours.filter((h) => h.hour >= from && h.hour <= to);
  const max = Math.max(1, ...shown.map((h) => h.revenue));
  const peak = withSales.reduce((a, b) => (b.revenue > a.revenue ? b : a));
  const perDay = (q: number) => (period > 1 ? Math.round(q / period) : q);
  const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;

  return html`
  <div id="busy" class="p-hours" role="img" aria-label="Sales per hour">
    ${shown.map((h) => html`
    <div class="p-hours__col ${h.hour === peak.hour ? 'is-peak' : ''}" title="${hh(h.hour)} · ${h.orders} orders · ${azn(h.revenue)}">
      <span class="p-hours__bar" style="--h:${Math.round((h.revenue / max) * 100)}%"></span>
      <span class="p-hours__label num">${String(h.hour).padStart(2, '0')}</span>
    </div>`)}
  </div>
  <p class="t-subhead" style="margin:0">Busiest: <strong class="num">${hh(peak.hour)}–${hh((peak.hour + 1) % 24)}</strong>
    <span class="t-secondary num"> · ${period > 1 ? `about ${azn(perDay(peak.revenue))} a day` : azn(peak.revenue)} · ${peak.orders} ${peak.orders === 1 ? 'order' : 'orders'}${period > 1 ? ` in ${period} days` : ''}</span></p>`;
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
