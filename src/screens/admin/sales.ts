// ─────────────────────────────────────────────────────────────
// ERP SCREEN: SALES
//   Day   /admin/sales?date=2026-11-18  every order of the day: menu value, discount,
//         what was paid, what the sold goods cost us and the gross profit of each order.
//   Month /admin/sales?month=2026-11    one row per day with the same numbers.
//   This page shows SALES ONLY: paid orders, their cost of goods and gross profit.
//   Staff use, treats, waste and expenses are losses — they live in the Monthly report.
//   ordersTable() is also used on a shift's page and a person's page.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, statCard, emptyState } from './layout.ts';
import { monthName, monthSwitcher } from './month.ts';
import { azn, orderNo } from '../../logic/money.ts';
import type { SalesSummary, SaleRow, DayResult } from '../../logic/reports.ts';

interface SalesData {
  date: string;
  previousDay: string;
  nextDay: string;
  isToday: boolean;
  summary: SalesSummary;
  day: DayResult;
  orders: SaleRow[];
}

interface SalesMonthData {
  month: string;
  previousMonth: string;
  nextMonth: string;
  isCurrentMonth: boolean;
  today: string;
  /** Every day of the month so far, newest first */
  days: DayResult[];
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "12%" of sales, or "—" */
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '—');
/** Money, or a grey dash for 0 */
const money = (q: number) => (q ? azn(q) : html`<span class="t-secondary">—</span>`);
/** "−1.20 ₼" in red, or a grey dash for 0 */
const minus = (q: number) => (q ? html`<span class="p-delta--minus">−${azn(q)}</span>` : html`<span class="t-secondary">—</span>`);
/** Profit: green, or red "Loss" below 0 */
const profit = (q: number) => (q < 0
  ? html`<span class="p-badge p-badge--danger">Loss ${azn(-q)}</span>`
  : html`<span class="p-badge p-badge--ready">${azn(q)}</span>`);

/** Day / Month switch at the top of the Sales page */
function viewSwitch(active: 'day' | 'month', date: string): SafeHtml {
  return html`
    <div class="p-seg" role="tablist" aria-label="Show">
      <a role="tab" class="p-seg__link" aria-selected="${active === 'day'}" href="/admin/sales?date=${date}">Day</a>
      <a role="tab" class="p-seg__link" aria-selected="${active === 'month'}" href="/admin/sales?month=${date.slice(0, 7)}">Month</a>
    </div>`;
}

const STATUS: Record<SaleRow['status'], { label: string; badge: string }> = {
  open: { label: 'Open', badge: 'p-badge--accent' },
  paid: { label: 'Paid', badge: 'p-badge--ready' },
  staff: { label: 'Staff use', badge: 'p-badge--staff' },
  void: { label: 'Cancelled', badge: 'p-badge--danger' },
};

/** "2026-11-18" → "Wed 18 Nov 2026" */
function prettyDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
}

const timeOf = (dateTime: string | null) => (dateTime ? dateTime.slice(11, 16) : '—');

export function salesScreen({ date, previousDay, nextDay, isToday, summary, day, orders }: SalesData): SafeHtml {
  return adminPage({
    title: 'Sales',
    section: 'sales',
    subtitle: prettyDate(date),
    actions: html`
    ${viewSwitch('day', date)}
    <nav class="p-month" aria-label="Day">
      <a class="p-btn p-btn--tinted" href="/admin/sales?date=${previousDay}" aria-label="Previous day">‹</a>
      <a class="p-btn p-btn--tinted p-btn--sm" href="/admin/sales">Today</a>
      ${isToday
        ? html`<span class="p-btn p-btn--tinted" aria-disabled="true">›</span>`
        : html`<a class="p-btn p-btn--tinted" href="/admin/sales?date=${nextDay}" aria-label="Next day">›</a>`}
    </nav>`,
    body: html`
    ${moneyCards(day, summary.itemsWithoutCost)}

    ${orders.length === 0
      ? emptyState('No orders on this day', 'Orders from the POS will show up here.')
      : html`
    ${ordersTable(orders)}
    <p class="t-footnote t-secondary">Only paid orders count as sales. “Before discount” is the menu price, “Paid” is what the guest paid. “Cost of goods” is what the sold items cost us; “Gross profit” = Paid − Cost of goods. Staff use, treats and cancelled orders are listed for reference — their cost is in the <a class="p-link" href="/admin/month">Monthly report</a>. “A → B” means A opened the order and B closed it.</p>`}`,
  });
}

/** Cards on top: sales, discounts, cost of the goods sold, gross profit, cash, card — for a day or a whole month */
function moneyCards(t: Omit<DayResult, 'date'>, itemsWithoutCost = 0): SafeHtml {
  return html`
    <div class="p-stats">
      ${statCard('Sales', azn(t.revenue), `${t.orders} paid ${t.orders === 1 ? 'order' : 'orders'} · avg ${azn(t.orders ? Math.round(t.revenue / t.orders) : 0)}`)}
      ${statCard('Discounts', t.discount ? `−${azn(t.discount)}` : azn(0), t.discount ? `${pct(t.discount, t.subtotal)} of ${azn(t.subtotal)} menu price` : 'No discounts')}
      ${statCard('Cost of goods', azn(t.cost), `${pct(t.cost, t.revenue)} of sales${itemsWithoutCost ? ` · ${itemsWithoutCost} without cost` : ''}`)}
      <div class="p-stat">
        <span class="t-footnote t-secondary">Gross profit</span>
        <span class="p-stat__value num">${t.grossProfit < 0 ? html`<span class="p-delta--minus">−${azn(-t.grossProfit)}</span>` : azn(t.grossProfit)}</span>
        <span class="t-footnote t-secondary num">${pct(t.grossProfit, t.revenue)} margin · sales − cost of goods</span>
      </div>
      ${statCard('Cash', azn(t.cash), t.revenue ? `${pct(t.cash, t.revenue)} of sales` : 'Paid in cash')}
      ${statCard('Card', azn(t.card), t.revenue ? `${pct(t.card, t.revenue)} of sales` : 'Paid by card')}
    </div>`;
}

/** Adds up days (for a total row or the month cards) */
export function sumDays(days: DayResult[]): Omit<DayResult, 'date'> {
  const t: Omit<DayResult, 'date'> = { orders: 0, subtotal: 0, discount: 0, cash: 0, card: 0, revenue: 0, cost: 0, grossProfit: 0, waste: 0, staffCost: 0, treatCost: 0, treatItems: 0, result: 0 };
  for (const d of days) {
    for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += d[k];
  }
  return t;
}

/** One row per day: orders, menu price, discount, paid, cash, card, cost of goods, gross profit, margin + a total row.
 *  full = true (Monthly report) also shows staff use, treats and the profit after them.
 *  Used on Sales → Month (sales only) and on the Monthly report (full). */
export function daysTable(days: DayResult[], totalLabel: string, today: string, full = true): SafeHtml {
  const total = sumDays(days);
  const active = (d: Omit<DayResult, 'date'>) => d.revenue !== 0 || (full && (d.staffCost !== 0 || d.treatItems !== 0));
  const treats = (d: Omit<DayResult, 'date'>) => (d.treatItems
    ? html`${d.treatCost ? minus(d.treatCost) : ''} <span class="t-footnote t-secondary">${d.treatItems} pc</span>`
    : html`<span class="t-secondary">—</span>`);
  const row = (label: SafeHtml, d: Omit<DayResult, 'date'>, cls = '') => html`
        <tr class="${cls}">
          <td class="t-headline p-nowrap">${label}</td>
          <td class="r">${d.orders || html`<span class="t-secondary">—</span>`}</td>
          <td class="r t-secondary">${money(d.subtotal)}</td>
          <td class="r">${minus(d.discount)}</td>
          <td class="r t-headline">${money(d.revenue)}</td>
          <td class="r t-secondary">${money(d.cash)}</td>
          <td class="r t-secondary">${money(d.card)}</td>
          <td class="r">${money(d.cost)}</td>
          ${full ? '' : html`<td class="r">${d.revenue ? profit(d.grossProfit) : html`<span class="t-secondary">—</span>`}</td>`}
          <td class="r t-secondary">${pct(d.grossProfit, d.revenue)}</td>
          ${full ? html`
          <td class="r">${minus(d.staffCost)}</td>
          <td class="r p-nowrap">${treats(d)}</td>
          <td class="r">${active(d) ? profit(d.result) : html`<span class="t-secondary">—</span>`}</td>` : ''}
        </tr>`;
  return html`
    <div class="p-table-wrap">
      <table class="p-table p-table--compact">
        <thead><tr>
          <th>Day</th><th class="r">Orders</th><th class="r">Before discount</th><th class="r">Discount</th><th class="r">Paid</th>
          <th class="r">Cash</th><th class="r">Card</th><th class="r">Cost of goods</th>
          ${full ? '' : html`<th class="r">Gross profit</th>`}<th class="r">Margin</th>
          ${full ? html`<th class="r">Staff use</th><th class="r">Treats</th><th class="r">Profit</th>` : ''}
        </tr></thead>
        <tbody>
          ${days.map((d) => row(html`<a class="p-link" href="/admin/sales?date=${d.date}">${d.date === today ? 'Today' : WEEKDAYS[new Date(`${d.date}T12:00:00Z`).getUTCDay()]} <span class="t-footnote t-secondary num">${d.date.slice(8, 10)}.${d.date.slice(5, 7)}</span></a>`, d, active(d) ? '' : 'is-muted'))}
          ${row(html`${totalLabel}`, total, 'p-table__total')}
        </tbody>
      </table>
    </div>`;
}

/** Month view: one row per day — orders, menu price, discount, paid, cost, staff, treats, profit. */
export function salesMonthScreen({ month, previousMonth, nextMonth, isCurrentMonth, today, days }: SalesMonthData): SafeHtml {
  return adminPage({
    title: 'Sales',
    section: 'sales',
    subtitle: `${monthName(month)}${isCurrentMonth ? ' · so far' : ''} · tap a day to see its orders`,
    actions: html`${viewSwitch('month', isCurrentMonth ? today : `${month}-01`)}${monthSwitcher('/admin/sales', { month, previousMonth, nextMonth, isCurrentMonth })}`,
    body: html`
    ${moneyCards(sumDays(days))}

    ${days.length === 0
      ? emptyState('Nothing in this month yet', 'Days appear here once the month has started.')
      : html`
    ${daysTable(days, monthName(month), today, false)}
    <p class="t-footnote t-secondary">Paid orders only. Paid = before discount − discount. Cost of goods = what the sold items cost us. Gross profit = Paid − Cost of goods; Margin = Gross profit ÷ Paid. Staff use, treats, waste, stock counts and expenses are in the <a class="p-link" href="/admin/month">Monthly report</a>.</p>`}`,
  });
}

/** "Cash", "Card", "Cash + Card" (paid orders), "—" otherwise */
function paymentText(o: SaleRow): string {
  if (o.status !== 'paid') return '—';
  if (o.cash_amount && o.card_amount) return 'Cash + Card';
  return o.card_amount ? 'Card' : 'Cash';
}

/** "Aysel" — or "Murad → Aysel" when one person opened the order and another closed it */
function byText(o: SaleRow): string {
  const closer = o.closed_by_name ?? o.opened_by_name ?? '—';
  return o.opened_by_name && o.closed_by_name && o.opened_by_name !== o.closed_by_name ? `${o.opened_by_name} → ${o.closed_by_name}` : closer;
}

/** Money of one paid order: paid, cost of the sold items (treats not included) and gross profit.
 *  Staff use, open and cancelled orders are not sales: no money here. */
function orderMoney(o: SaleRow): { paid: number; cost: number; profit: number } | null {
  if (o.status !== 'paid') return null;
  const cost = o.cost - o.treat_cost;
  return { paid: o.total, cost, profit: o.total - cost };
}

/** Orders with time, table, who sold it, status, payment and the money of each order, with a total row. */
export function ordersTable(orders: SaleRow[]): SafeHtml {
  const counted = orders.filter((o) => o.status === 'paid');
  const total = counted.reduce((t, o) => {
    const m = orderMoney(o)!;
    return {
      subtotal: t.subtotal + o.subtotal, discount: t.discount + o.discount,
      paid: t.paid + m.paid, cost: t.cost + m.cost, profit: t.profit + m.profit,
    };
  }, { subtotal: 0, discount: 0, paid: 0, cost: 0, profit: 0 });
  const dash = html`<span class="t-secondary">—</span>`;

  return html`
    <div class="p-table-wrap">
      <table class="p-table p-table--compact">
        <thead><tr>
          <th>Order</th><th>Table</th><th>Time</th><th>Shift</th><th>By</th><th>Status</th><th>Payment</th>
          <th class="r">Items</th><th class="r">Before discount</th><th class="r">Discount</th><th class="r">Paid</th>
          <th class="r">Cost of goods</th><th class="r">Gross profit</th>
        </tr></thead>
        <tbody>
          ${orders.map((o) => {
            const m = orderMoney(o);
            const paid = o.status === 'paid';
            return html`
          <tr class="${o.status === 'void' ? 'is-muted' : ''}">
            <td class="t-headline num p-nowrap"><a class="p-link" href="/admin/orders/${o.id}">${orderNo(o.day_no)}</a>${o.refunded_amount ? html` <span class="p-badge p-badge--danger">Refunded</span>` : ''}</td>
            <td>${o.table_name}</td>
            <td class="num p-nowrap">${timeOf(o.created_at)}${o.paid_at ? `–${timeOf(o.paid_at)}` : ''}</td>
            <td class="p-nowrap">${o.shift_id
              ? html`<a class="p-link" href="/admin/shifts/${o.shift_id}" title="Opened by ${o.shift_opened_by ?? '—'}">Shift ${o.shift_no}</a>`
              : html`<span class="t-secondary">—</span>`}</td>
            <td>${byText(o)}</td>
            <td><span class="p-badge ${STATUS[o.status].badge}">${STATUS[o.status].label}</span></td>
            <td class="t-secondary p-nowrap">${paymentText(o)}</td>
            <td class="r">${o.item_count}</td>
            <td class="r t-secondary">${paid || o.status === 'open' ? money(o.subtotal) : html`<span class="t-secondary">—</span>`}</td>
            <td class="r p-nowrap">${o.discount ? html`${minus(o.discount)}${o.discount_percent ? html` <span class="t-footnote t-secondary">${o.discount_percent}%</span>` : ''}` : html`<span class="t-secondary">—</span>`}</td>
            <td class="r t-headline">${paid ? azn(o.total) : o.status === 'open' ? html`<span class="t-secondary">${azn(o.total)}</span>` : html`<span class="t-secondary">—</span>`}</td>
            <td class="r p-nowrap">${m && m.cost ? azn(m.cost) : dash}</td>
            <td class="r">${m ? profit(m.profit) : dash}</td>
          </tr>`;
          })}
          ${counted.length ? html`
          <tr class="p-table__total">
            <td class="t-headline" colspan="8">Total · ${counted.length} paid</td>
            <td class="r">${money(total.subtotal)}</td>
            <td class="r">${minus(total.discount)}</td>
            <td class="r t-headline">${azn(total.paid)}</td>
            <td class="r">${azn(total.cost)}</td>
            <td class="r">${profit(total.profit)}</td>
          </tr>` : ''}
        </tbody>
      </table>
    </div>`;
}
