// ─────────────────────────────────────────────────────────────
// TICKET TEXT: what is printed on paper
//   • bar ticket      — new items for the barista (and CANCEL lines)
//   • guest receipt   — after payment: "2x Croissant   4.00   8.00" (qty x name, price, line total),
//                       treats as minus lines, Subtotal, DISCOUNT % (tall), TOTAL (big), payment
//   • bill            — the same before payment, for the guest to check (no payment lines)
//   • X / Z report    — shift totals (X = so far, Z = closed shift)
//   • test page
// A ticket is a list of lines; printing.ts turns it into printer bytes
// (or plain text for the preview). Thermal printers can't print ə, ş, ₼ …
// so text is converted to plain ASCII (ə → e, ₼ → AZN).
// ─────────────────────────────────────────────────────────────
import type { Qepik } from './types.ts';
import type { ShiftSummary } from './shifts.ts';

export type Line =
  // big = double width and height (half the characters fit); tall = double height only
  | { text: string; bold?: boolean; big?: boolean; tall?: boolean; align?: 'left' | 'center' | 'right' }
  | { rule: true; double?: boolean }   // ------------------------  (double: ========)
  | { feed: number }; // empty lines

export interface Ticket {
  lines: Line[];
}

const ASCII: Record<string, string> = {
  'ə': 'e', 'Ə': 'E', 'ş': 's', 'Ş': 'S', 'ç': 'c', 'Ç': 'C', 'ğ': 'g', 'Ğ': 'G', 'ı': 'i', 'İ': 'I',
  'ö': 'o', 'Ö': 'O', 'ü': 'u', 'Ü': 'U', '₼': 'AZN', '·': '-', '–': '-', '—': '-', '’': "'", '‘': "'", '“': '"', '”': '"', '×': 'x', '−': '-',
};

/** Plain ASCII that any thermal printer can print. */
export function toAscii(text: string): string {
  return [...text].map((ch) => ASCII[ch] ?? (ch.charCodeAt(0) < 128 ? ch : '?')).join('');
}

/** 1840 → "18.40" (the currency is written once at the top/bottom) */
const money = (q: Qepik) => `${q < 0 ? '-' : ''}${(Math.abs(q) / 100).toFixed(2)}`;

/** "Latte x2 ............ 11.60" — left text and right text on one line. */
export function twoCols(left: string, right: string, width: number): string {
  const l = toAscii(left);
  const r = toAscii(right);
  const space = width - r.length - 1;
  const cut = l.length > space ? `${l.slice(0, Math.max(0, space - 1))}.` : l;
  return `${cut}${' '.repeat(Math.max(1, width - cut.length - r.length))}${r}`;
}

const t = (text: string, extra: Omit<Extract<Line, { text: string }>, 'text'> = {}): Line => ({ text: toAscii(text), ...extra });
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
  /** A bill before payment: "BILL" on top, no Cash / Card / Change */
  bill?: boolean;
}

/** Splits a long header / footer line at spaces so nothing is cut off on narrow paper. */
function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of toAscii(text).split(' ')) {
    if (line && (line + ' ' + word).length > width) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out;
}

/** "2x Croissant            4.00     8.00": name on the left, unit price and line total in columns. */
function itemLines(qty: number, name: string, price: string, total: string, width: number): string[] {
  const right = `${price.padStart(8)}${total.padStart(9)}`;
  const left = toAscii(`${qty}x ${name}`);
  const room = width - right.length - 1;
  if (left.length <= room) return [left.padEnd(width - right.length) + right];
  return [left.slice(0, width), ' '.repeat(width - right.length) + right];   // long name: numbers on the next line
}

export function receiptTicket(r: ReceiptData, width: number): Ticket {
  const headerLines = r.header.split('\n').filter((x) => x.trim());
  const row = (left: string, right: string, extra: Omit<Extract<Line, { text: string }>, 'text'> = {}) => t(twoCols(left, right, width), extra);
  const at = when(r.paidAt ?? new Date()).replace(',', '');
  return {
    lines: [
      ...headerLines.flatMap((h, i) => (i === 0 ? [t(h, { align: 'center', big: true, bold: true })] : wrap(h, width).map((x) => t(x, { align: 'center' })))),
      { feed: 1 },
      ...(r.bill ? [t('BILL - NOT PAID YET', { bold: true, tall: true, align: 'center' })] : []),
      { rule: true, double: true },
      row(`Order ${r.orderNo}`, r.table),
      row(at, `Cashier: ${r.cashier}`),
      { rule: true, double: true },
      t(`${'Item'.padEnd(width - 17)}${'Price'.padStart(8)}${'Total'.padStart(9)}`, { bold: true }),
      { rule: true },
      ...r.items.flatMap((i) => [
        ...itemLines(i.qty, i.name, money(i.unitPrice), money(i.unitPrice * i.qty), width).map((x) => t(x)),
        ...(i.treat ? [t(twoCols(`   ${i.treat}x treat (free)`, money(-i.unitPrice * i.treat), width))] : []),
      ]),
      { rule: true },
      ...(r.discount ? [
        row('Subtotal', money(r.subtotal)),
        row(r.discountPercent ? `DISCOUNT ${r.discountPercent}%` : 'DISCOUNT', money(-r.discount), { bold: true, tall: true }),
      ] : []),
      { rule: true, double: true },
      // big text is double width, so the line holds half the characters
      t(twoCols('TOTAL AZN', money(r.total), Math.floor(width / 2)), { bold: true, big: true }),
      { rule: true, double: true },
      ...(r.bill ? [] : [
        ...(r.cash ? [row(r.card ? 'Paid in cash' : 'Cash received', money(r.card ? r.cash : (r.received ?? r.cash)))] : []),
        ...(r.card ? [row('Paid by card', money(r.card))] : []),
        ...(r.change ? [row('Change', money(r.change))] : []),
        ...(r.cash || r.card ? [{ feed: 1 } as Line] : []),
      ]),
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
