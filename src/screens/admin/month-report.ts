// ─────────────────────────────────────────────────────────────
// ERP SCREEN: MONTHLY REPORT  (address: /admin/month?month=2026-11)
//
//   • Profit step by step: sales − cost − losses = PROFIT FROM GOODS; − fixed costs & expenses = NET PROFIT
//   • Losses in one row: staff use, waste, stock counts (at cost)
//   • Profit & loss step by step:
//       menu prices − discounts = sales; sales − cost of goods = gross profit
//       − staff use − treats − waste − count difference = profit from goods
//       − expenses paid this month (salaries, market, repairs … not supplier payments)
//       ± money missing or extra when shifts were counted = net profit
//   • Money in & out (first, above the sales cards): cash and card in, every expense out
//     (supplier payments are here, not in profit — goods become cost only when sold, wasted or lost)
//   • Profit & loss starts at menu prices − discounts = sales, so a discount is never taken off twice
//   • Every day of the month (discount, cash, card, cost, staff, treats, profit) and best sellers
// Sections are stacked one under the other, like the other ERP pages.
// Use ‹ › to see earlier months.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, statCard, emptyState } from './layout.ts';
import { azn } from '../../logic/money.ts';
import type { MonthReport } from '../../logic/reports.ts';
import { categoryLabel, type MonthMoney } from '../../logic/expenses.ts';
import { monthName, monthSwitcher } from './month.ts';
import { monthCards } from './expenses.ts';
import { daysTable, sumDays } from './sales.ts';

interface MonthReportData {
  report: MonthReport;
  money: MonthMoney;
  /** What the goods in stock are worth now */
  stockValue: number;
  previousMonth: string;
  nextMonth: string;
  isCurrentMonth: boolean;
  today: string;
}

/** A take-away amount: "−12.50 ₼", a gain "+3.00 ₼", nothing "—" */
const less = (q: number) => (q > 0 ? `−${azn(q)}` : q < 0 ? `+${azn(-q)}` : '—');
/** Profit in green, loss in red: "120.00 ₼" / "−40.00 ₼" */
const signed = (q: number) => html`<span class="${q < 0 ? 'p-delta--minus' : 'p-delta--plus'}">${q < 0 ? '−' : ''}${azn(Math.abs(q))}</span>`;
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '—');

/**
 * Net profit and "Left this month" side by side, line by line.
 * Sales and expenses are the same in both; only the goods line differs:
 * profit takes off the goods USED this month, money takes off what was PAID to suppliers.
 */
function profitVsLeft(r: MonthReport, money: MonthMoney): SafeHtml {
  const used = r.totals.cost + r.losses.total;
  const paid = money.paidSuppliers;
  const diff = paid - used;
  const left = r.totals.revenue - r.spentTotal - paid + r.drawer.total;
  const notPaid = money.delivered - paid;   // > 0: part of this month's goods still owed; < 0: an old debt was paid
  const shelf = money.delivered - used;      // > 0: more came in than was used (still on the shelf)
  return html`
        <div class="p-table-wrap">
          <table class="p-table p-table--compact">
            <thead><tr><th>Net profit and “Left this month” side by side</th><th class="r">Net profit</th><th class="r">Left this month</th><th class="r">Difference</th></tr></thead>
            <tbody>
              <tr><td>Sales</td><td class="r num">+${azn(r.totals.revenue)}</td><td class="r num">+${azn(r.totals.revenue)}</td><td class="r t-secondary">—</td></tr>
              <tr><td>Rent, salaries, market and other expenses</td><td class="r num">${less(r.spentTotal)}</td><td class="r num">${less(r.spentTotal)}</td><td class="r t-secondary">—</td></tr>
              ${r.drawer.total ? html`<tr><td>Drawer differences at shift close</td><td class="r num">${less(-r.drawer.total)}</td><td class="r num">${less(-r.drawer.total)}</td><td class="r t-secondary">—</td></tr>` : ''}
              <tr>
                <td><strong>Goods</strong>
                  <div class="t-footnote t-secondary">Net profit: goods <strong>used</strong> this month (cost of goods ${azn(r.totals.cost)} + losses ${azn(r.losses.total)}) · Left: money <strong>paid</strong> to suppliers this month</div></td>
                <td class="r num">${less(used)}</td><td class="r num">${less(paid)}</td>
                <td class="r num t-headline">${diff === 0 ? '—' : `${diff > 0 ? '−' : '+'}${azn(Math.abs(diff))}`}</td>
              </tr>
              <tr class="p-table__total"><td>Result</td><td class="r">${signed(r.netProfit)}</td><td class="r">${signed(left)}</td>
                <td class="r num t-headline">${diff === 0 ? '—' : `${diff > 0 ? '−' : '+'}${azn(Math.abs(diff))}`}</td></tr>
            </tbody>
          </table>
        </div>
        <p class="t-footnote t-secondary" style="margin:0">Goods this month: suppliers brought ${azn(money.delivered)} · you used ${azn(used)} → ${shelf >= 0 ? `${azn(shelf)} more stayed on the shelf` : `${azn(-shelf)} came from earlier stock`} ·
          ${notPaid > 0 ? `${azn(notPaid)} of it not paid yet (debt)` : notPaid < 0 ? `you also paid ${azn(-notPaid)} of an older debt` : 'all of it paid'}.
          So you paid ${azn(paid)} for goods and used ${azn(used)}: ${diff === 0 ? 'the same.' : diff > 0 ? `${azn(diff)} paid goods are still on the shelf — not used, so not in the profit yet.` : `${azn(-diff)} of the used goods were not paid this month (earlier stock or debt).`}</p>`;
}

export function monthReportScreen(d: MonthReportData): SafeHtml {
  const { report: r, money } = d;
  const t = r.totals;
  const sums = sumDays(r.days);

  return adminPage({
    title: 'Monthly report',
    section: 'month',
    subtitle: `${monthName(r.month)}${d.isCurrentMonth ? ' · so far' : ''} · Sales are paid orders only. Staff use is not a sale, but its cost is a loss.`,
    actions: monthSwitcher('/admin/month', { month: r.month, ...d }),
    body: html`
      <section class="p-section">
        <h2>Money in &amp; out</h2>
        ${monthCards(money)}
        <ul class="p-list">
          <li class="p-row">
            <div class="p-row__main"><span class="t-headline">Goods in stock now</span><span class="t-footnote t-secondary">Ingredients and counted items, at average cost</span></div>
            <span class="p-row__end num">${azn(d.stockValue)}</span>
          </li>
        </ul>
        ${money.byCategory.length ? html`
        <div class="p-choices">
          ${money.byCategory.map((c) => html`<a class="p-badge num" href="/admin/expenses?month=${r.month}">${c.label} · ${azn(c.total)}</a>`)}
        </div>` : ''}
        <p class="t-footnote t-secondary" style="margin:0">Only money: what came in (paid sales) and what went out (every payment, suppliers too). For what you earned, see Profit below.</p>
        ${profitVsLeft(r, money)}
      </section>


    <section class="p-section">
      <h2>Profit · step by step</h2>
      <div class="p-ladder">
        ${statCard('Sales', azn(t.revenue), `${r.orders} ${r.orders === 1 ? 'order' : 'orders'} · avg ${azn(r.average)}`)}
        ${statCard('− Cost of goods', less(t.cost), `What the sold goods cost us · ${pct(t.grossProfit, t.revenue)} margin`)}
        ${statCard('− Losses', less(r.losses.total), 'Staff, treats, waste, counts')}
        <div class="p-stat p-stat--key">
          <span class="t-footnote t-secondary">= Profit from goods</span>
          <span class="p-stat__value num">${signed(r.goodsProfit)}</span>
          <span class="t-footnote t-secondary num">${pct(r.goodsProfit, t.revenue)} of sales · what the goods earned</span>
        </div>
        ${statCard('− Fixed costs & expenses', less(r.spentTotal), r.spent.slice(0, 3).map((c) => categoryLabel(c.category)).join(', ') || 'Rent, salaries, utilities …')}
        ${r.drawer.missing || r.drawer.extra ? statCard('± Drawer differences', less(-r.drawer.total) === '—' ? azn(0) : less(-r.drawer.total), `Shift close: missing ${azn(r.drawer.missing)} · extra ${azn(r.drawer.extra)}`) : ''}
        <div class="p-stat p-stat--key">
          <span class="t-footnote t-secondary">= Net profit</span>
          <span class="p-stat__value num">${signed(r.netProfit)}</span>
          <span class="t-footnote t-secondary num">${money.stillToPay
            ? `${azn(money.stillToPay)} still to pay → about ${r.netProfit - money.stillToPay < 0 ? '−' : ''}${azn(Math.abs(r.netProfit - money.stillToPay))}`
            : `${pct(r.netProfit, t.revenue)} of sales · after everything`}</span>
        </div>
      </div>
      <p class="t-footnote t-secondary" style="margin:0"><strong>Profit from goods</strong> shows how selling goes: prices, cost, waste, staff use — the same as on the Dashboard and Sales, day by day. <strong>Net profit</strong> is what the café really earned after rent, salaries, other expenses and drawer differences (money missing or extra when a shift was counted) of this month. Supplier payments are in neither: goods count when they are used.</p>
    </section>

    <section class="p-section">
      <h2>Losses · <span class="num">${less(r.losses.total)}</span></h2>
      <div class="p-stats">
        <div class="p-stat p-stat--staff">
          <span class="t-footnote t-secondary">Staff use · at cost</span>
          <span class="p-stat__value num">${less(r.losses.staff)}</span>
          <span class="t-footnote t-secondary"><a class="p-link" href="/admin/staff?month=${r.month}">Who used what ›</a></span>
        </div>
        ${statCard('Treats', less(r.losses.treats), 'Free for guests (ikram), at cost')}
        ${statCard('Waste', less(r.losses.waste), 'Spoiled or thrown away')}
        ${statCard('Stock counts', less(r.losses.count), `lost ${azn(r.countLost)} · extra ${azn(r.countExtra)}`)}
      </div>
    </section>

      <section class="p-section">
        <h2>Profit &amp; loss</h2>
        <div class="p-table-wrap">
          <table class="p-table p-table--compact p-pl">
            <tbody>
              <tr><td class="t-secondary">Sales at menu prices</td><td class="r t-secondary">${azn(sums.subtotal)}</td></tr>
              <tr><td class="t-secondary">Discounts given</td><td class="r t-secondary">${less(sums.discount)}</td></tr>
              <tr class="p-pl__sum"><td>Sales (what guests paid) <span class="t-footnote t-secondary">cash ${azn(sums.cash)} · card ${azn(sums.card)}</span></td><td class="r">${azn(t.revenue)}</td></tr>
              <tr><td class="t-secondary">Cost of goods sold</td><td class="r t-secondary">${less(t.cost)}</td></tr>
              <tr class="p-pl__sum"><td>Gross profit <span class="t-footnote t-secondary">${pct(t.grossProfit, t.revenue)} margin</span></td><td class="r">${azn(t.grossProfit)}</td></tr>
              <tr><td class="t-secondary">Staff use (at cost)</td><td class="r t-secondary">${less(r.losses.staff)}</td></tr>
              <tr><td class="t-secondary">Treats for guests (at cost)</td><td class="r t-secondary">${less(r.losses.treats)}</td></tr>
              <tr><td class="t-secondary">Waste</td><td class="r t-secondary">${less(r.losses.waste)}</td></tr>
              <tr><td class="t-secondary">Stock counts (lost − extra)</td><td class="r t-secondary">${less(r.losses.count)}</td></tr>
              <tr class="p-pl__sum"><td>Profit from goods</td><td class="r">${signed(r.goodsProfit)}</td></tr>
              ${r.spent.length === 0
                ? html`<tr><td class="t-secondary">Expenses</td><td class="r t-secondary">—</td></tr>`
                : r.spent.map((c) => html`<tr><td class="t-secondary">${categoryLabel(c.category)}</td><td class="r t-secondary">${less(c.total)}</td></tr>`)}
              ${r.drawer.missing || r.drawer.extra ? html`<tr><td class="t-secondary"><a class="p-link" href="/admin/shifts/cash?month=${r.month}">Drawer differences at shift close</a> <span class="t-footnote">missing ${azn(r.drawer.missing)} · extra ${azn(r.drawer.extra)}</span></td><td class="r t-secondary">${less(-r.drawer.total)}</td></tr>` : ''}
              <tr class="p-table__total p-pl__net"><td>Net profit</td><td class="r">${signed(r.netProfit)}</td></tr>
            </tbody>
          </table>
        </div>
        <p class="t-footnote t-secondary" style="margin:0">Supplier payments are not here: goods you buy go into stock and become cost when they are sold, wasted, used by staff or lost.</p>
      </section>

      <section class="p-section">
        <h2>Day by day</h2>
        ${r.days.length === 0
          ? emptyState('No days yet', 'This month has not started.')
          : daysTable(r.days, monthName(r.month), d.today)}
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
