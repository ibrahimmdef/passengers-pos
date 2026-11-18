// ─────────────────────────────────────────────────────────────
// EKRAN: AYLIQ İŞÇİ İSTİFADƏSİ  (ünvan: /reports/staff?month=2026-11)
//
// Staff masasından ayda nə qədər məhsul getdiyini göstərir.
// Satış və ya mənfəət deyil — yalnız say və menyu qiymətinə görə dəyər.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import { page, navbar } from './layout.ts';
import { azn } from '../logic/money.ts';
import type { StaffUsage } from '../logic/reports.ts';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-11" → "November 2026" */
function monthName(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

interface StaffReportData extends StaffUsage {
  previousMonth: string;
  nextMonth: string;
  isCurrentMonth: boolean;
}

export function staffReportScreen(data: StaffReportData): SafeHtml {
  const { month, products, totals } = data;
  const biggestQty = Math.max(1, ...products.map((p) => p.qty));
  const perDay = totals.days ? `${(totals.qty / totals.days).toFixed(1)} per working day` : 'No staff use yet';

  return page({
    title: 'Staff use',
    body: html`
<div class="p-page">
  ${navbar('Reports', { href: '/kassa', label: 'Tables' })}

  <main class="p-page__main">
    <div class="p-page__head">
      <div>
        <h1 class="t-large-title">Staff use</h1>
        <p class="t-subhead t-secondary">Items from the Staff table. Taken from stock only — not counted as sales or profit.</p>
      </div>
      ${monthSwitcher(data)}
    </div>

    <div class="p-stats">
      ${statCard('Items used', String(totals.qty), perDay)}
      ${statCard('Staff orders', String(totals.orders), `on ${totals.days} ${totals.days === 1 ? 'day' : 'days'}`)}
      ${statCard('Menu value', azn(totals.menu_value), 'At menu prices, for reference only')}
    </div>

    ${products.length === 0
      ? html`
    <div class="p-empty">
      <p class="t-headline">No staff use in ${monthName(month)}</p>
      <p class="t-subhead t-secondary">Items recorded on the Staff table will show up here.</p>
    </div>`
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
  </main>
</div>`,
  });
}

function monthSwitcher({ month, previousMonth, nextMonth, isCurrentMonth }: StaffReportData): SafeHtml {
  return html`
  <nav class="p-month" aria-label="Month">
    <a class="p-btn p-btn--tinted" href="/reports/staff?month=${previousMonth}" aria-label="Previous month">‹</a>
    <span class="t-headline">${monthName(month)}</span>
    ${isCurrentMonth
      ? html`<span class="p-btn p-btn--tinted" aria-disabled="true">›</span>`
      : html`<a class="p-btn p-btn--tinted" href="/reports/staff?month=${nextMonth}" aria-label="Next month">›</a>`}
  </nav>`;
}

function statCard(label: string, value: string, note: string): SafeHtml {
  return html`
  <div class="p-stat">
    <span class="t-footnote t-secondary">${label}</span>
    <span class="p-stat__value num">${value}</span>
    <span class="t-footnote t-secondary num">${note}</span>
  </div>`;
}
