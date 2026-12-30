// ─────────────────────────────────────────────────────────────
// TICKET TEXT: what is printed on paper
//   • bar ticket      — new items for the barista (and CANCEL lines)
//   • guest receipt   — after payment, in Azerbaijani: "Kruasan   2   4.00   8.00" (name, quantity,
//                       unit price, line total), treats as minus lines, Ara cəm, ENDİRİM %, YEKUN (big), payment
//   • bill            — the same before payment, for the guest to check (no payment lines)
//   • X / Z report    — shift totals (X = so far, Z = closed shift)
//   • day report      — the whole working day: all shifts together, and everything sold
//   • test page
// A ticket is a list of lines; printing.ts turns it into printer bytes.
// Text keeps the Azerbaijani letters (ə ş ç ğ ı ö ü); printing.ts prints them with the
// Turkish code page + a home-made ə (or as e s c … when "Plain letters" is on).
// Other signs a printer can't print are replaced here (₼ → AZN, — → -).
// ─────────────────────────────────────────────────────────────
import { translate } from '../lang/index.ts';
import type { Qepik } from './types.ts';
import type { ShiftSummary } from './shifts.ts';
import type { DayReport } from './reports.ts';

export type Line =
  // big = double width and height (half the characters fit); tall = double height only
  | { text: string; bold?: boolean; big?: boolean; tall?: boolean; align?: 'left' | 'center' | 'right' }
  | { rule: true; double?: boolean; dots?: boolean }   // ------------  (double: ======, dots: ......)
  | { logo: true }   // the Passengers logo picture (public/img/receipt-logo.pbm), centred
  | { feed: number }; // empty lines

export interface Ticket {
  lines: Line[];
}

/** The Azerbaijani letters the printer can print (see printing.ts) */
export const AZ_LETTERS = 'əƏşŞçÇğĞıİöÖüÜ';
const SIGNS: Record<string, string> = {
  '₼': 'AZN', '·': '-', '–': '-', '—': '-', '’': "'", '‘': "'", '“': '"', '”': '"', '×': 'x', '−': '-',
  // these signs are where our printer font keeps the Azerbaijani letters (AZ_SLOTS in printing.ts)
  '{': '(', '}': ')', '[': '(', ']': ')', '<': '(', '>': ')', '\\': '/', '|': '/', '^': '', '_': '-', '`': "'", '~': '-', ';': ',', '$': 'USD',
};
const PLAIN: Record<string, string> = {
  'ə': 'e', 'Ə': 'E', 'ş': 's', 'Ş': 'S', 'ç': 'c', 'Ç': 'C', 'ğ': 'g', 'Ğ': 'G', 'ı': 'i', 'İ': 'I', 'ö': 'o', 'Ö': 'O', 'ü': 'u', 'Ü': 'U',
};

/** Text the printer can print: ASCII + Azerbaijani letters; other signs replaced (₼ → AZN). */
export function printable(text: string): string {
  return [...text].map((ch) => SIGNS[ch] ?? (ch.charCodeAt(0) < 128 || AZ_LETTERS.includes(ch) ? ch : plainLatin(ch))).join('');
}

/** è é ñ … → e e n (the letter without its mark); anything else → "?" */
function plainLatin(ch: string): string {
  const base = ch.normalize('NFD')[0] ?? '';
  return base.charCodeAt(0) < 128 && /[A-Za-z]/.test(base) ? base : '?';
}

/** Plain ASCII for printers without Azerbaijani letters: ə → e, ş → s, ₼ → AZN. */
export function toAscii(text: string): string {
  return [...printable(text)].map((ch) => PLAIN[ch] ?? ch).join('');
}

/** 1840 → "18.40" (the currency is written once at the top/bottom) */
const money = (q: Qepik) => `${q < 0 ? '-' : ''}${(Math.abs(q) / 100).toFixed(2)}`;

/** "Latte x2 ............ 11.60" — left text and right text on one line. */
export function twoCols(left: string, right: string, width: number): string {
  const l = printable(left);
  const r = printable(right);
  const space = width - r.length - 1;
  const cut = l.length > space ? `${l.slice(0, Math.max(0, space - 1))}.` : l;
  return `${cut}${' '.repeat(Math.max(1, width - cut.length - r.length))}${r}`;
}

const t = (text: string, extra: Omit<Extract<Line, { text: string }>, 'text'> = {}): Line => ({ text: printable(text), ...extra });
/** The same, in the language of the screens (bar ticket and reports; the guest receipt is always Azerbaijani) */
const tr: typeof t = (text, extra) => t(translate(text), extra);
const when = (d: Date) => d.toLocaleString('en-GB', { timeZone: 'Asia/Baku', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// ══ Bar ticket ══════════════════════════════════════════════

export interface BarLine {
  name: string;
  /** What the guest chose: "Kiwi 25 ml + Mango 25 ml" */
  note?: string;
  /** positive = make it, negative = cancelled */
  qty: number;
}

export function barTicket(o: { table: string; orderNo: string; cashier: string; lines: BarLine[]; at?: Date }): Ticket {
  const make = o.lines.filter((l) => l.qty > 0);
  const cancel = o.lines.filter((l) => l.qty < 0);
  // chosen syrups under the drink, one per line, so the barista sees them at once
  const portion = (l: BarLine) => [t(`${Math.abs(l.qty)} x ${l.name}`, { big: true }), ...(l.note ? l.note.split(' + ').map((x) => t(`   ${x}`, { tall: true, bold: true })) : [])];
  return {
    lines: [
      tr(o.table, { big: true, align: 'center' }),
      t(`${o.orderNo} - ${o.cashier} - ${when(o.at ?? new Date()).slice(-5)}`, { align: 'center' }),
      { rule: true },
      ...make.flatMap(portion),
      ...(cancel.length ? [{ rule: true } as Line, tr('CANCEL', { bold: true, align: 'center' }), ...cancel.flatMap(portion)] : []),
      { feed: 2 },
    ],
  };
}

// ══ Guest receipt ═══════════════════════════════════════════

export interface ReceiptData {
  header: string;
  footer: string;
  table: string;
  orderNo: string;
  cashier: string;
  /** treat = how many of the line are free (ikram) */
  items: { name: string; note?: string; qty: number; unitPrice: Qepik; total: Qepik; treat?: number }[];
  subtotal: Qepik;
  discount: Qepik;
  /** % chosen at payment (0 = none) */
  discountPercent: number;
  total: Qepik;
  /** Paid in cash / by card (both = "Cash + Card") */
  cash: Qepik;
  card: Qepik;
  /** Cash handed over (cash payments) */
  received: Qepik | null;
  change: Qepik | null;
  paidAt?: Date;
  /** A bill before payment: "HESAB" on top, no cash / card / change */
  bill?: boolean;
  /** Logo picture on top; then every header line is small (otherwise the first one is large) */
  logo?: boolean;
}

/** Splits a long header / footer line at spaces so nothing is cut off on narrow paper. */
function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of printable(text).split(' ')) {
    if (line && (line + ' ' + word).length > width) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out;
}

/** Column widths after the product name: quantity, unit price, line total (quantity x price) */
const COLS = [4, 8, 9] as const;
const columns = (qty: string, price: string, total: string) => `${qty.padStart(COLS[0])}${price.padStart(COLS[1])}${total.padStart(COLS[2])}`;
const COLS_WIDTH = COLS[0] + COLS[1] + COLS[2];

/** "Kruasan                 2    4.00     8.00": name, quantity, unit price, line total. */
function itemLines(name: string, qty: string, price: string, total: string, width: number): string[] {
  const left = printable(name);
  const right = columns(qty, price, total);
  if (left.length <= width - COLS_WIDTH - 1) return [left.padEnd(width - COLS_WIDTH) + right];
  return [left.slice(0, width), ' '.repeat(width - COLS_WIDTH) + right];   // long name: numbers on the next line
}

// The guest receipt and the bill are in Azerbaijani.
// Clean layout: logo, address, who / when, Mehsul · Say · Qiymet · Cem, Ara cem, ENDIRIM, YEKUN, payment, thank you.
export function receiptTicket(r: ReceiptData, width: number): Ticket {
  const headerLines = r.header.split('\n').filter((x) => x.trim());
  const row = (left: string, right: string, extra: Omit<Extract<Line, { text: string }>, 'text'> = {}) => t(twoCols(left, right, width), extra);
  const at = when(r.paidAt ?? new Date()).replace(',', '');
  return {
    lines: [
      ...(r.logo ? [{ logo: true } as Line] : []),
      ...headerLines.flatMap((h, i) => (i === 0 && !r.logo ? [t(h, { align: 'center', big: true, bold: true })] : wrap(h, width).map((x) => t(x, { align: 'center' })))),
      ...(r.bill ? [{ feed: 1 } as Line, t('HESAB', { bold: true, align: 'center' })] : []),
      { rule: true, dots: true },
      row('Kassir:', r.cashier),
      row(`Sifariş ${r.orderNo}`, translate(r.table)),   // "Table 5" → "Masa 5" when the screens are in Azerbaijani
      row('Tarix:', at),
      { rule: true, dots: true },
      t(`${'Məhsul'.padEnd(width - COLS_WIDTH)}${columns('Say', 'Qiymət', 'Cəm')}`),
      { feed: 1 },
      ...r.items.flatMap((i) => [
        ...itemLines(i.name, String(i.qty), money(i.unitPrice), money(i.unitPrice * i.qty), width).map((x) => t(x)),
        ...(i.note ? wrap(i.note, width - 2).map((x) => t(`  ${x}`)) : []),
        ...(i.treat ? itemLines('  ikram (pulsuz)', String(i.treat), money(i.unitPrice), money(-i.unitPrice * i.treat), width).map((x) => t(x, { bold: true })) : []),   // treats stand out
      ]),
      { rule: true, dots: true },
      ...(r.discount ? [
        row('Ara cəm', money(r.subtotal)),
        row(r.discountPercent ? `ENDİRİM ${r.discountPercent}%` : 'ENDİRİM', money(-r.discount)),
      ] : []),
      // big text is double width, so the line holds half the characters
      t(twoCols('YEKUN', `${money(r.total)} AZN`, Math.floor(width / 2)), { big: true }),   // big is enough, not bold
      ...(r.bill ? [] : [
        ...(r.cash ? [row(r.card ? 'NAĞD' : 'NAĞD VERİLDİ', money(r.card ? r.cash : (r.received ?? r.cash)))] : []),
        ...(r.card ? [row('KART', money(r.card))] : []),
        ...(r.change ? [row('QAYTARILAN', money(r.change))] : []),
      ]),
      { feed: 1 },
      t('.'.repeat(Math.floor(width * 0.6)), { align: 'center' }),
      ...r.footer.split('\n').filter((x) => x.trim()).flatMap((f) => wrap(f, width).map((x) => t(x, { align: 'center' }))),
      { feed: 3 },
    ],
  };
}

// ══ X / Z report ════════════════════════════════════════════

export function shiftReportTicket(kind: 'X' | 'Z', z: ShiftSummary, width: number, at = new Date()): Ticket {
  const row = (l: string, r: string, bold = false) => t(twoCols(translate(l), translate(r), width), { bold });
  const s = z.shift;
  return {
    lines: [
      tr(`${kind} REPORT`, { big: true, align: 'center', bold: true }),
      tr(kind === 'X' ? 'Shift still open - interim totals' : 'Shift closed', { align: 'center' }),
      tr(`Shift ${s.shift_no} - ${s.work_day.slice(8, 10)}.${s.work_day.slice(5, 7)}.${s.work_day.slice(0, 4)}`, { align: 'center' }),
      { rule: true },
      row('Opened', `${s.opened_at.slice(8, 10)}.${s.opened_at.slice(5, 7)} ${s.opened_at.slice(11, 16)} ${s.opened_by_name}`),
      ...(s.closed_at ? [row('Closed', `${s.closed_at.slice(8, 10)}.${s.closed_at.slice(5, 7)} ${s.closed_at.slice(11, 16)} ${s.closed_by_name ?? ''}`)] : []),
      row('Printed', when(at)),
      { rule: true },
      row('Paid orders', String(z.orders)),
      row('SALES AZN', money(z.revenue), true),
      row('  Cash', money(z.cash)),
      row('  Card', money(z.card)),
      ...(z.discount ? [row(`Discounts (${z.discountOrders})`, `-${money(z.discount)}`)] : []),
      { rule: true },
      ...z.byCashier.map((c) => row(`${c.name} (${c.orders})`, money(c.revenue))),
      ...(z.byCashier.length ? [{ rule: true } as Line] : []),
      ...(z.treatItems ? [row('Treats (free)', `${z.treatItems} items`)] : []),
      row('Staff use (not sales)', `${z.staffItems} items`),
      row('Cancelled orders', `${z.voidOrders} / ${money(z.voidValue)}`),
      ...(z.refunds ? [row('Refunds', `${z.refunds} / -${money(z.refundValue)}`)] : []),
      row('Open tables', String(z.openOrders)),
      { rule: true },
      row('Cash at start', money(s.opening_cash)),
      row('Cash sales', money(z.cash)),
      ...(z.cashOut ? [row(`Cash out (${z.cashOutCount})`, `-${money(z.cashOut)}`)] : []),
      row('EXPECTED CASH', money(z.expectedCash), true),
      ...(kind === 'Z' && s.counted_cash !== null ? [
        row('Counted cash', money(s.counted_cash)),
        row('DIFFERENCE', money(s.counted_cash - (s.expected_cash ?? 0)), true),
        ...(s.note ? [tr(`Note: ${s.note}`)] : []),
      ] : []),
      { feed: 3 },
    ],
  };
}

// ══ Day report ══════════════════════════════════════════════

export function dayReportTicket(r: DayReport, width: number, at = new Date()): Ticket {
  const row = (l: string, v: string, bold = false) => t(twoCols(translate(l), translate(v), width), { bold });
  const open = r.shifts.some((s) => !s.shift.closed_at);
  const hm = (dt: string | null) => (dt ? dt.slice(11, 16) : 'open');
  const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '-' : ''}${money(Math.abs(v))}`;
  return {
    lines: [
      tr('DAY REPORT', { big: true, align: 'center', bold: true }),
      tr(`${r.date.slice(8, 10)}.${r.date.slice(5, 7)}.${r.date.slice(0, 4)}`, { align: 'center', bold: true }),
      ...(open ? [tr('A shift is still open - totals so far', { align: 'center' })] : []),
      { rule: true },
      row('Printed', when(at)),
      { rule: true },
      row('Paid orders', String(r.day.orders)),
      row('SALES AZN', money(r.day.revenue), true),
      row('  Cash', money(r.day.cash)),
      row('  Card', money(r.day.card)),
      ...(r.day.discount ? [row('Discounts', `-${money(r.day.discount)}`)] : []),
      ...(r.cashOut ? [row('Cash out', `-${money(r.cashOut)}`)] : []),
      ...(r.day.treatItems ? [row('Treats (free)', `${r.day.treatItems} items`)] : []),
      row('Staff use (not sales)', `${r.staffItems} items`),
      { rule: true },
      tr('SHIFTS', { bold: true }),
      ...r.shifts.map((s) => row(`${s.shift.shift_no}. ${hm(s.shift.opened_at)}-${hm(s.shift.closed_at)} ${s.shift.opened_by_name}`, money(s.revenue))),
      { rule: true },
      // The drawer, shift by shift: where the cash became less or more
      ...(r.drawer.length ? [
        tr('CASH IN THE DRAWER', { bold: true }),
        ...r.drawer.flatMap((d) => [
          ...(d.between ? [
            row(d.leftCounted ? 'Last shift left' : 'Last shift should have', money(d.left ?? 0)),
            row(`Changed before shift ${d.shift_no}`, signed(d.between), true),
          ] : []),
          row(`${d.shift_no}. Started with`, money(d.opening)),
          ...(d.cashSales ? [row('   Cash sales', signed(d.cashSales))] : []),
          ...(d.cashOut ? [row('   Cash out', signed(-d.cashOut))] : []),
          row('   Should be', money(d.expected)),
          ...(d.closed_at ? [
            row('   Counted', d.counted === null ? 'not counted' : money(d.counted)),
            ...(d.during ? [row('   Missing / extra', signed(d.during), true)] : []),
          ] : []),
        ]),
        { rule: true } as Line,
      ] : []),
      ...(r.otherDay ? [row('Tables opened / paid on another day', money(r.otherDay)), { rule: true } as Line] : []),
      tr('SOLD', { bold: true }),
      ...r.products.map((p) => row(`${p.qty} x ${p.name}`, money(p.revenue))),
      ...(r.products.length ? [] : [tr('Nothing yet')]),
      { feed: 3 },
    ],
  };
}

// ══ Test page ═══════════════════════════════════════════════

export function testTicket(header: string, width: number): Ticket {
  return {
    lines: [
      ...header.split('\n').filter((x) => x.trim()).map((h, i) => t(h, { align: 'center', big: i === 0 })),
      { rule: true },
      tr('Printer test', { bold: true, align: 'center' }),
      t(twoCols(translate('Left side'), translate('Right side'), width)),
      t('1234567890'.repeat(Math.ceil(width / 10)).slice(0, width)),
      t(when(new Date()), { align: 'center' }),
      { feed: 3 },
    ],
  };
}
