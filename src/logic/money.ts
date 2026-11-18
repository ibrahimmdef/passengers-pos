// ─────────────────────────────────────────────────────────────
// PUL, TARİX VƏ NÖMRƏ FORMATI
// Pul həmişə qəpiklə hesablanır, yalnız ekranda manata çevrilir.
// ─────────────────────────────────────────────────────────────
import type { Qepik } from './types.ts';

/**
 * Qəpiki ekranda göstərilən mətnə çevirir.
 *   1840   → "18.40 ₼"
 *   124050 → "1,240.50 ₼"
 * (public/js/kassa.js-də eyni funksiya var — ikisi eyni qalmalıdır.)
 */
export function azn(amount: Qepik): string {
  const negative = amount < 0;
  const [whole = '0', cents = '00'] = (Math.abs(amount) / 100).toFixed(2).split('.');
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '−' : ''}${withCommas}.${cents} ₼`;
}

/**
 * Kassirin yazdığı məbləği qəpiyə çevirir.
 *   "18.40" / "18,40" → 1840,  "18" → 1800,  "abc" → null
 */
export function parseAzn(text: string | undefined): Qepik | null {
  const clean = String(text ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

/** Bakı vaxtı ilə bugünkü tarix: "2026-11-18" */
export function businessDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku' }).format(now);
}

/** Sifariş nömrəsi: 7 → "#007" */
export function orderNo(dayNo: number): string {
  return `#${String(dayNo).padStart(3, '0')}`;
}

/** Nə qədər vaxt keçib: "2026-11-18 14:32:05" → "12 min" və ya "1 h 5 min" */
export function since(localDateTime: string, now: Date = new Date()): string {
  const started = new Date(localDateTime.replace(' ', 'T'));
  const minutes = Math.max(0, Math.floor((now.getTime() - started.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
