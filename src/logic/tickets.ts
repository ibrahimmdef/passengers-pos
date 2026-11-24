// ─────────────────────────────────────────────────────────────
// TICKET TEXT: what is printed on paper
//   • bar ticket      — new items for the barista (and CANCEL lines)
//   • guest receipt   — after payment, in Azerbaijani: "Kruasan   2   4.00   8.00" (name, quantity,
//                       unit price, line total), treats as minus lines, Ara cəm, ENDİRİM %, YEKUN (big), payment
//   • bill            — the same before payment, for the guest to check (no payment lines)
//   • X / Z report    — shift totals (X = so far, Z = closed shift)
//   • test page
// A ticket is a list of lines; printing.ts turns it into printer bytes.
// Text keeps the Azerbaijani letters (ə ş ç ğ ı ö ü); printing.ts prints them with the
// Turkish code page + a home-made ə (or as e s c … when "Plain letters" is on).
// Other signs a printer can't print are replaced here (₼ → AZN, — → -).
// ─────────────────────────────────────────────────────────────
import type { Qepik } from './types.ts';
import type { ShiftSummary } from './shifts.ts';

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
  '₼': 'AZN', '·': '-', '–': '-', '—': '-', '’': "'", '‘': "'", '“': '"', '”': '"', '×': 'x', '−': '-', '{': '(', '}': ')',
};
const PLAIN: Record<string, string> = {
  'ə': 'e', 'Ə': 'E', 'ş': 's', 'Ş': 'S', 'ç': 'c', 'Ç': 'C', 'ğ': 'g', 'Ğ': 'G', 'ı': 'i', 'İ': 'I', 'ö': 'o', 'Ö': 'O', 'ü': 'u', 'Ü': 'U',
};

/** Text the printer can print: ASCII + Azerbaijani letters; other signs replaced (₼ → AZN). */
export function printable(text: string): string {
  return [...text].map((ch) => SIGNS[ch] ?? (ch.charCodeAt(0) < 128 || AZ_LETTERS.includes(ch) ? ch : '?')).join('');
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
const when = (d: Date) => d.toLocaleString('en-GB', { timeZone: 'Asia/Baku', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// ══ Bar ticket ══════════════════════════════════════════════

export interface BarLine {
  name: string;
  /** positive = make it, negative = cancelled */
  qty: number;
}

export function barTicket(o: { table: string; orderNo: string; cashier: string; lines: BarLine[]; at?: Date }): Ticket {
  const make = o.lines.filter((l) => l.qty > 0);
  const cancel = o.lines.filter((l) => l.qty < 0);
  return {
    lines: [
      t(o.table, { big: true, align: 'center' }),
      t(`${o.orderNo} - ${o.cashier} - ${when(o.at ?? new Date()).slice(-5)}`, { align: 'center' }),
      { rule: true },
      ...make.map((l) => t(`${l.qty} x ${l.name}`, { big: true })),
      ...(cancel.length ? [{ rule: true } as Line, t('CANCEL', { bold: true, align: 'center' }), ...cancel.map((l) => t(`${-l.qty} x ${l.name}`, { big: true }))] : []),
      { feed: 2 },
    ],
  };
}

// ══ Guest receipt ═══════════════════════════════════════════

/** The words printed on the receipt and the bill. Changeable in ERP → Settings → Receipt words. */
export const RECEIPT_WORDS = {
  bill: 'HESAB',
  cashier: 'Kassir:',
  order: 'Sifariş',
  date: 'Tarix:',
  item: 'Məhsul',
  qty: 'Say',
  price: 'Qiymət',
  total: 'Cəm',
  treat: 'ikram (pulsuz)',
  subtotal: 'Ara cəm',
  discount: 'ENDİRİM',
  grandTotal: 'YEKUN',
  cashGiven: 'NAĞD VERİLDİ',
  cash: 'NAĞD',
  card: 'KART',
  change: 'QAYTARILAN',
};
export type ReceiptWords = typeof RECEIPT_WORDS;
export type ReceiptWord = keyof ReceiptWords;

/** For ERP → Settings: what each word is, and the longest it can be (so the columns stay straight) */
export const RECEIPT_WORD_INFO: Record<ReceiptWord, { label: string; max: number }> = {
  bill: { label: 'Bill title (before payment)', max: 30 },
  cashier: { label: 'Cashier', max: 16 },
  order: { label: 'Order (before the number)', max: 16 },
  date: { label: 'Date', max: 16 },
  item: { label: 'Column: product', max: 20 },
  qty: { label: 'Column: quantity', max: 3 },
  price: { label: 'Column: price', max: 7 },
  total: { label: 'Column: line total', max: 8 },
  treat: { label: 'Treat line', max: 20 },
  subtotal: { label: 'Before discount', max: 20 },
  discount: { label: 'Discount', max: 16 },
  grandTotal: { label: 'To pay (large letters)', max: 12 },
  cashGiven: { label: 'Cash given (cash payment)', max: 20 },
  cash: { label: 'Cash part (cash + card)', max: 20 },
  card: { label: 'Card', max: 20 },
  change: { label: 'Change', max: 20 },
};

/** Saved words (JSON in settings.receiptWords) over the defaults; empty or unknown ones are ignored. */
export function receiptWords(json: string): ReceiptWords {
  const words = { ...RECEIPT_WORDS };
  try {
    const saved = JSON.parse(json || '{}') as Record<string, unknown>;
    for (const key of Object.keys(RECEIPT_WORDS) as ReceiptWord[]) {
      const v = saved[key];
      if (typeof v === 'string' && v.trim()) words[key] = v.trim().slice(0, RECEIPT_WORD_INFO[key].max);
    }
  } catch { /* broken JSON: the defaults */ }
  return words;
}

export interface ReceiptData {
  header: string;
  footer: string;
  table: string;
  orderNo: string;
  cashier: string;
  /** treat = how many of the line are free (ikram) */
  items: { name: string; qty: number; unitPrice: Qepik; total: Qepik; treat?: number }[];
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
  /** Printed words (ERP → Settings); the defaults when not given */
  words?: ReceiptWords;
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
  const w = r.words ?? RECEIPT_WORDS;
  return {
    lines: [
      ...(r.logo ? [{ logo: true } as Line] : []),
      ...headerLines.flatMap((h, i) => (i === 0 && !r.logo ? [t(h, { align: 'center', big: true, bold: true })] : wrap(h, width).map((x) => t(x, { align: 'center' })))),
      ...(r.bill ? [{ feed: 1 } as Line, t(w.bill, { bold: true, align: 'center' })] : []),
      { rule: true, dots: true },
      row(w.cashier, r.cashier),
      row(`${w.order} ${r.orderNo}`, r.table),
      row(w.date, at),
      { rule: true, dots: true },
      t(`${printable(w.item).padEnd(width - COLS_WIDTH)}${columns(printable(w.qty), printable(w.price), printable(w.total))}`),
      { feed: 1 },
      ...r.items.flatMap((i) => [
        ...itemLines(i.name, String(i.qty), money(i.unitPrice), money(i.unitPrice * i.qty), width).map((x) => t(x)),
        ...(i.treat ? itemLines(`  ${w.treat}`, String(i.treat), money(i.unitPrice), money(-i.unitPrice * i.treat), width).map((x) => t(x, { bold: true })) : []),   // treats stand out
      ]),
      { rule: true, dots: true },
      ...(r.discount ? [
        row(w.subtotal, money(r.subtotal)),
        row(r.discountPercent ? `${w.discount} ${r.discountPercent}%` : w.discount, money(-r.discount)),
      ] : []),
      // big text is double width, so the line holds half the characters
      t(twoCols(w.grandTotal, `${money(r.total)} AZN`, Math.floor(width / 2)), { big: true }),   // big is enough, not bold
      ...(r.bill ? [] : [
        ...(r.cash ? [row(r.card ? w.cash : w.cashGiven, money(r.card ? r.cash : (r.received ?? r.cash)))] : []),
        ...(r.card ? [row(w.card, money(r.card))] : []),
        ...(r.change ? [row(w.change, money(r.change))] : []),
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
  const row = (l: string, r: string, bold = false) => t(twoCols(l, r, width), { bold });
  const s = z.shift;
  return {
    lines: [
      t(`${kind} REPORT`, { big: true, align: 'center', bold: true }),
      t(kind === 'X' ? 'Shift still open - interim totals' : 'Shift closed', { align: 'center' }),
      t(`Shift #${s.id}`, { align: 'center' }),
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
        ...(s.note ? [t(`Note: ${s.note}`)] : []),
      ] : []),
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
      t('Printer test', { bold: true, align: 'center' }),
      t(twoCols('Left', 'Right', width)),
      t('1234567890'.repeat(Math.ceil(width / 10)).slice(0, width)),
      t(when(new Date()), { align: 'center' }),
      { feed: 3 },
    ],
  };
}
