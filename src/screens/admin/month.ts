// ─────────────────────────────────────────────────────────────
// MONTH HELPERS for ERP screens: "November 2026" and the ‹ month › switcher
// (Staff use, Expenses).
// ─────────────────────────────────────────────────────────────
import { translate } from '../../lang/index.ts';
import { html, type SafeHtml } from '../html.ts';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-11" → "November 2026" */
export function monthName(month: string): string {
  return `${translate(MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? '')} ${month.slice(0, 4)}`;
}

/** ‹ November 2026 › — links to `${href}?month=…`; no "next" after the current month
 *  (canGoNext overrides it, e.g. Expenses can show next month for paying rent ahead). */
export function monthSwitcher(href: string, m: { month: string; previousMonth: string; nextMonth: string; isCurrentMonth: boolean; canGoNext?: boolean }): SafeHtml {
  return html`
  <nav class="p-month" aria-label="Month">
    <a class="p-btn p-btn--tinted" href="${href}?month=${m.previousMonth}" aria-label="Previous month">‹</a>
    <span class="t-headline">${monthName(m.month)}</span>
    ${!(m.canGoNext ?? !m.isCurrentMonth)
      ? html`<span class="p-btn p-btn--tinted" aria-disabled="true">›</span>`
      : html`<a class="p-btn p-btn--tinted" href="${href}?month=${m.nextMonth}" aria-label="Next month">›</a>`}
  </nav>`;
}
