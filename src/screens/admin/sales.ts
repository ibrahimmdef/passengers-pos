// ─────────────────────────────────────────────────────────────
// ERP SCREEN: SALES  (address: /admin/sales?date=2026-11-18)
//   All orders of the chosen day with their shift (Shift 1, 2 … of the day) and who sold them. The totals on top count paid orders only.
//   ordersTable() is also used on a shift's page (ERP → Shifts → a shift).
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, statCard, emptyState } from './layout.ts';
import { profitNote } from './dashboard.ts';
import { azn, orderNo } from '../../logic/money.ts';
import type { SalesSummary, SaleRow } from '../../logic/reports.ts';

interface SalesData {
  date: string;
  previousDay: string;
  nextDay: string;
  isToday: boolean;
  summary: SalesSummary;
  orders: SaleRow[];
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

export function salesScreen({ date, previousDay, nextDay, isToday, summary, orders }: SalesData): SafeHtml {
  return adminPage({
    title: 'Sales',
    section: 'sales',
    subtitle: prettyDate(date),
    actions: html`
    <nav class="p-month" aria-label="Day">
      <a class="p-btn p-btn--tinted" href="/admin/sales?date=${previousDay}" aria-label="Previous day">‹</a>
      <a class="p-btn p-btn--tinted p-btn--sm" href="/admin/sales">Today</a>
      ${isToday
        ? html`<span class="p-btn p-btn--tinted" aria-disabled="true">›</span>`
        : html`<a class="p-btn p-btn--tinted" href="/admin/sales?date=${nextDay}" aria-label="Next day">›</a>`}
    </nav>`,
    body: html`
    <div class="p-stats">
      ${statCard('Sales', azn(summary.revenue), `${summary.orders} paid ${summary.orders === 1 ? 'order' : 'orders'} · avg ${azn(summary.average)}`)}
      ${statCard('Gross profit', azn(summary.profit), profitNote(summary))}
      ${statCard('Cash', azn(summary.cash))}
      ${statCard('Card', azn(summary.card))}
    </div>

    ${orders.length === 0
      ? emptyState('No orders on this day', 'Orders from the POS will show up here.')
      : html`
    ${ordersTable(orders)}
    <p class="t-footnote t-secondary">Only paid orders count as sales. Staff use and cancelled orders are listed for reference. “Shift 1, 2 …” is the shift of that day (tap it to see who opened it). “By” is who closed the order; “A → B” means A opened it and B closed it.</p>`}`,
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

/** Orders with time, table, who sold it, status, payment and total. */
export function ordersTable(orders: SaleRow[]): SafeHtml {
  return html`
    <div class="p-table-wrap">
      <table class="p-table">
        <thead><tr>
          <th>Order</th><th>Table</th><th>Opened</th><th>Closed</th><th>Shift</th><th>By</th><th>Status</th><th>Payment</th>
          <th class="r">Items</th><th class="r">Total</th>
        </tr></thead>
        <tbody>
          ${orders.map((o) => html`
          <tr class="${o.status === 'void' ? 'is-muted' : ''}">
            <td class="t-headline num">${orderNo(o.day_no)}</td>
            <td>${o.table_name}</td>
            <td class="num">${timeOf(o.created_at)}</td>
            <td class="num">${timeOf(o.paid_at)}</td>
            <td class="p-nowrap">${o.shift_id
              ? html`<a class="p-link" href="/admin/shifts/${o.shift_id}" title="Opened by ${o.shift_opened_by ?? '—'}">Shift ${o.shift_no}</a>`
              : html`<span class="t-secondary">—</span>`}</td>
            <td>${byText(o)}</td>
            <td><span class="p-badge ${STATUS[o.status].badge}">${STATUS[o.status].label}</span></td>
            <td class="t-secondary">${paymentText(o)}${o.discount ? html` <span class="p-badge p-badge--accent">−${o.discount_percent ? `${o.discount_percent}%` : azn(o.discount)}</span>` : ''}</td>
            <td class="r">${o.item_count}</td>
            <td class="r">${o.status === 'paid' ? azn(o.total) : html`<span class="t-secondary">${azn(o.total)}</span>`}</td>
          </tr>`)}
        </tbody>
      </table>
    </div>`;
}
