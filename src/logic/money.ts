// ─────────────────────────────────────────────────────────────
// MONEY, DATE AND NUMBER FORMATTING
// Money is always calculated in qepik and only converted to manat for display.
// ─────────────────────────────────────────────────────────────
import type { Qepik } from './types.ts';

/**
 * Formats qepik for display.
 *   1840   → "18.40 ₼"
 *   124050 → "1,240.50 ₼"
 * (public/js/pos.js has the same function — keep the two identical.)
 */
export function azn(amount: Qepik): string {
  const negative = amount < 0;
  const [whole = '0', cents = '00'] = (Math.abs(amount) / 100).toFixed(2).split('.');
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '−' : ''}${withCommas}.${cents} ₼`;
}

/**
 * Parses an amount typed by the cashier into qepik.
 *   "18.40" / "18,40" → 1840,  "18" → 1800,  "abc" → null
 */
export function parseAzn(text: string | undefined): Qepik | null {
  const clean = String(text ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

/**
 * The café's working day ends at 02:00, not at midnight:
 * a sale at 01:30 on the 19th still belongs to the 18th.
 */
export const DAY_ENDS_AT_HOUR = 2;

/** The working day in Baku time: "2026-11-18" (until 02:00 on the 19th) */
export function businessDate(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() - DAY_ENDS_AT_HOUR * 3600_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku' }).format(shifted);
}

/** Order number: 7 → "#007" */
export function orderNo(dayNo: number): string {
  return `#${String(dayNo).padStart(3, '0')}`;
}

/** Time elapsed: "2026-11-18 14:32:05" → "12 min" or "1 h 5 min" */
export function since(localDateTime: string, now: Date = new Date()): string {
  const started = new Date(localDateTime.replace(' ', 'T'));
  const minutes = Math.max(0, Math.floor((now.getTime() - started.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
