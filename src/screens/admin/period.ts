// ─────────────────────────────────────────────────────────────
// ERP SCREEN: PERIOD REPORT   /admin/period?from=2026-06&to=2026-11
//   Several months together: turnover (sales), cash / card, gross profit, losses,
//   expenses and net profit — added up, and month by month below.
//   Quick choices: last 3 / 6 / 12 months, this year; or pick the first and last month.
//   Each month is counted exactly like the Monthly report (click a month to open it).
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, statCard } from './layout.ts';
import { monthName } from './month.ts';
import { azn } from '../../logic/money.ts';
import { categoryLabel } from '../../logic/expenses.ts';
import type { PeriodReport } from '../../logic/reports.ts';

interface PeriodData {
  report: PeriodReport;
  thisMonth: string;
  /** Quick choices: label → from month */
  quick: { label: string; from: string }[];
}

/** A take-away amount: "−12.50 ₼", a gain "+3.00 ₼" */
const less = (q: number) => (q > 0 ? `−${azn(q)}` : q < 0 ? `+${azn(-q)}` : azn(0));
const money = (q: number) => html`<span class="${q < 0 ? 'p-delta--minus' : ''}">${q < 0 ? `−${azn(-q)}` : azn(q)}</span>`;

export function periodScreen({ report: r, thisMonth, quick }: PeriodData): SafeHtml {
  const count = r.months.length;
  const margin = r.total.revenue ? Math.round((r.total.grossProfit / r.total.revenue) * 100) : 0;
  return adminPage({
    title: 'Period report',
    section: 'period',
    subtitle: `${monthName(r.from)} – ${monthName(r.to)} · ${count} ${count === 1 ? 'month' : 'months'}${r.to === thisMonth ? ' (this month so far)' : ''}`,
    body: html`
    <form class="p-inline" method="get" action="/admin/period" style="flex-wrap:wrap">
      ${quick.map((q) => html`<a class="p-btn p-btn--sm ${q.from === r.from && r.to === thisMonth ? 'p-btn--filled' : 'p-btn--tinted'}" href="/admin/period?from=${q.from}&to=${thisMonth}">${q.label}</a>`)}
      <span class="t-footnote t-secondary">or</span>
      <input class="p-input p-input--sm num" type="month" name="from" value="${r.from}" max="${thisMonth}" aria-label="First month" style="width:auto">
      <span class="t-secondary">–</span>
      <input class="p-input p-input--sm num" type="month" name="to" value="${r.to}" max="${thisMonth}" aria-label="Last month" style="width:auto">
      <button class="p-btn p-btn--tinted p-btn--sm">Show</button>
    </form>

    <div class="p-stats">
      ${statCard('Sales (turnover)', azn(r.total.revenue), `${r.total.orders} orders · average ${azn(r.average)}`)}
      ${statCard('Cash', azn(r.total.cash), `Card ${azn(r.total.card)}`)}
      ${statCard('Gross profit', azn(r.total.grossProfit), `Sales − cost of goods · ${margin}%`)}
      ${statCard('Net profit', r.total.netProfit < 0 ? `−${azn(-r.total.netProfit)}` : azn(r.total.netProfit), `After losses ${less(r.total.losses)} and expenses ${less(r.total.spent)}`)}
    </div>

    <section class="p-section">
      <h2>Month by month</h2>
      <div class="p-table-wrap">
        <table class="p-table p-table--compact">
          <thead><tr>
            <th>Month</th><th class="r">Orders</th><th class="r">Sales</th><th class="r">Cash</th><th class="r">Card</th>
            <th class="r">Cost</th><th class="r">Gross profit</th><th class="r">Losses</th><th class="r">Expenses</th><th class="r">Drawer ±</th><th class="r">Net profit</th>
          </tr></thead>
          <tbody>
            ${r.months.map((m) => html`
            <tr>
              <td class="t-headline"><a class="p-link" href="/admin/month?month=${m.month}">${monthName(m.month)}</a></td>
              <td class="r num">${m.orders}</td>
              <td class="r num t-headline">${azn(m.revenue)}</td>
              <td class="r num t-secondary">${azn(m.cash)}</td>
              <td class="r num t-secondary">${azn(m.card)}</td>
              <td class="r num">${less(m.cost)}</td>
              <td class="r num">${azn(m.grossProfit)}</td>
              <td class="r num">${less(m.losses)}</td>
              <td class="r num">${less(m.spent)}</td>
              <td class="r num">${less(-m.drawer)}</td>
              <td class="r num t-headline">${money(m.netProfit)}</td>
            </tr>`)}
            <tr class="p-table__total">
              <td>Total</td>
              <td class="r num">${r.total.orders}</td>
              <td class="r num">${azn(r.total.revenue)}</td>
              <td class="r num">${azn(r.total.cash)}</td>
              <td class="r num">${azn(r.total.card)}</td>
              <td class="r num">${less(r.total.cost)}</td>
              <td class="r num">${azn(r.total.grossProfit)}</td>
              <td class="r num">${less(r.total.losses)}</td>
              <td class="r num">${less(r.total.spent)}</td>
              <td class="r num">${less(-r.total.drawer)}</td>
              <td class="r num">${money(r.total.netProfit)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="t-footnote t-secondary">Sales − cost of goods = gross profit; − losses (staff use, treats, waste, count) − expenses (salaries, bills, market …; supplier payments are not here, the goods are in cost of goods) ± drawer (money missing or extra when shifts were counted) = net profit. Same as the Monthly report, added up.</p>
    </section>

    <section class="p-section">
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:var(--s3);align-items:start">
        <div class="p-table-wrap">
          <table class="p-table p-table--compact">
            <thead><tr><th>Losses</th><th class="r"></th></tr></thead>
            <tbody>
              <tr><td>Staff use</td><td class="r num">${less(r.losses.staff)}</td></tr>
              <tr><td>Treats</td><td class="r num">${less(r.losses.treats)}</td></tr>
              <tr><td>Waste</td><td class="r num">${less(r.losses.waste)}</td></tr>
              <tr><td>Count difference</td><td class="r num">${less(r.losses.count)}</td></tr>
              <tr class="p-table__total"><td>Total</td><td class="r num">${less(r.losses.total)}</td></tr>
            </tbody>
          </table>
        </div>
        <div class="p-table-wrap">
          <table class="p-table p-table--compact">
            <thead><tr><th>Expenses</th><th class="r"></th></tr></thead>
            <tbody>
              ${r.spent.length === 0 ? html`<tr><td class="t-secondary" colspan="2">No expenses</td></tr>` : r.spent.map((s) => html`<tr><td>${categoryLabel(s.category)}</td><td class="r num">${less(s.total)}</td></tr>`)}
              <tr class="p-table__total"><td>Total</td><td class="r num">${less(r.total.spent)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>`,
  });
}
