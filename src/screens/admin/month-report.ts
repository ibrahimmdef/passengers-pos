// ─────────────────────────────────────────────────────────────
// ERP SCREEN: MONTHLY REPORT  (address: /admin/month?month=2026-11)
//
//   • Money: in (paid sales) / out (expenses) / left / owed to suppliers
//   • Profit / loss of the month: sales − cost of goods − waste
//   • Every day of the month in a table, best sellers, expenses by category
// Use ‹ › to see earlier months.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, statCard, emptyState } from './layout.ts';
import { azn } from '../../logic/money.ts';
import type { MonthReport } from '../../logic/reports.ts';
import type { MonthMoney } from '../../logic/expenses.ts';
import { monthName, monthSwitcher } from './month.ts';
import { monthCards } from './expenses.ts';
import { resultsTable } from './dashboard.ts';

interface MonthReportData {
  report: MonthReport;
  money: MonthMoney;
  previousMonth: string;
  nextMonth: string;
  isCurrentMonth: boolean;
  today: string;
}

export function monthReportScreen(d: MonthReportData): SafeHtml {
  const { report: r, money } = d;
  const t = r.totals;
  const margin = t.revenue ? `${Math.round((t.grossProfit / t.revenue) * 100)}% margin` : 'Sales minus cost of goods';

  return adminPage({
    title: 'Monthly report',
    section: 'month',
    subtitle: `${monthName(r.month)}${d.isCurrentMonth ? ' · so far' : ''} · Paid orders only. Staff use is not a sale.`,
    actions: monthSwitcher('/admin/month', { month: r.month, ...d }),
    body: html`
    <section class="p-section">
      <h2>Money</h2>
      ${monthCards(money)}
      ${money.byCategory.length ? html`
      <div class="p-choices">
        ${money.byCategory.map((c) => html`<a class="p-badge num" href="/admin/expenses?month=${r.month}">${c.label} · ${azn(c.total)}</a>`)}
      </div>` : ''}
    </section>

    <section class="p-section">
      <h2>Profit &amp; loss</h2>
      <div class="p-stats">
        ${statCard('Sales', azn(t.revenue), `${r.orders} ${r.orders === 1 ? 'order' : 'orders'} · avg ${azn(r.average)}`)}
        ${statCard('Gross profit', azn(t.grossProfit), `${margin} · cost ${azn(t.cost)}`)}
        ${statCard('Waste', t.waste ? `−${azn(t.waste)}` : azn(0), 'Spoiled goods')}
        <div class="p-stat">
          <span class="t-footnote t-secondary">Profit / loss</span>
          <span class="p-stat__value num ${t.result < 0 ? 'p-delta--minus' : 'p-delta--plus'}">${t.result < 0 ? '−' : ''}${azn(Math.abs(t.result))}</span>
          <span class="t-footnote t-secondary">Sales − cost − waste</span>
        </div>
      </div>
      <p class="t-footnote t-secondary" style="margin:0">
        Staff use at cost: ${azn(t.staffCost)} (not in profit).
        Stock counts: lost ${azn(r.countLost)}, extra ${azn(r.countExtra)} (shown for reference, not in profit).
        Expenses are in “Money” above, not here.
      </p>
    </section>

    <section class="p-section">
      <h2>Day by day</h2>
      ${r.days.length === 0
        ? emptyState('No days yet', 'This month has not started.')
        : resultsTable(r.days, monthName(r.month), d.today)}
    </section>

    <section class="p-section">
      <h2>Best sellers</h2>
      ${r.top.length === 0
        ? emptyState('No sales this month', 'Paid orders will show up here.')
        : html`
      <ul class="p-list">
        ${r.top.map((p) => html`
        <li class="p-row">
          <div class="p-row__main">
            <span class="t-headline">${p.name}</span>
            <span class="t-footnote t-secondary num">${p.qty} sold · profit ${azn(p.profit)}</span>
          </div>
          <span class="p-row__end num">${azn(p.revenue)}</span>
        </li>`)}
      </ul>`}
    </section>`,
  });
}
