// ─────────────────────────────────────────────────────────────
// PRINTING: a queue + ESC/POS for thermal printers
//
//   • enqueue() only writes a job to the database (inside the sale's
//     transaction), so a sale never waits for or fails because of paper.
//   • The server runs processQueue() every second: it sends pending jobs.
//   • Printer connection (ERP → Settings):
//       preview → nothing is sent; the job shows up in ERP → Settings
//       device  → USB printer file, e.g. /dev/usb/lp0 (Linux),
//                 or a shared Windows printer, e.g. \\localhost\XP80
//       network → network printer, e.g. 192.168.1.50:9100
//   • A failed job stays "failed" until someone presses Retry.
// ─────────────────────────────────────────────────────────────
import { writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { connect } from 'node:net';
import { type Db, one, all, run } from '../database/db.ts';
import { getSettings, type Settings, type PrinterMode } from './settings.ts';
import { shiftReportTicket, dayReportTicket, testTicket, toAscii, type Line, type Ticket } from './tickets.ts';
import { dayReport } from './reports.ts';
import { shiftSummary } from './shifts.ts';
import { UserError } from './errors.ts';

export type JobKind = 'bar' | 'receipt' | 'bill' | 'x_report' | 'z_report' | 'test';

export interface PrintJob {
  id: number;
  kind: JobKind;
  title: string;
  body: string;
  status: 'pending' | 'printed' | 'failed';
  error: string | null;
  attempts: number;
  created_at: string;
  printed_at: string | null;
}

export function enqueue(db: Db, kind: JobKind, title: string, ticket: Ticket): number {
  return run(db, 'INSERT INTO print_jobs (kind, title, body) VALUES (?, ?, ?)', kind, title, JSON.stringify(ticket.lines)).id;
}

export function listJobs(db: Db, limit = 30): PrintJob[] {
  return all<PrintJob>(db, 'SELECT * FROM print_jobs ORDER BY id DESC LIMIT ?', limit);
}

export function failedCount(db: Db): number {
  return one<{ n: number }>(db, "SELECT count(*) AS n FROM print_jobs WHERE status = 'failed'")!.n;
}

/** Puts failed jobs (one, or all) back in the queue. */
export function retry(db: Db, id?: number): void {
  if (id) run(db, "UPDATE print_jobs SET status = 'pending', error = NULL WHERE id = ? AND status = 'failed'", id);
  else run(db, "UPDATE print_jobs SET status = 'pending', error = NULL WHERE status = 'failed'");
}

// ══ Turning lines into text / printer bytes ═════════════════

/** Where the logo stands in the preview text (ERP → Settings shows the picture there) */
export const LOGO_MARK = '[logo]';

/**
 * The logo for the printer: a black-and-white PBM picture (P4), 384 dots wide (fits 58 and 80 mm).
 * Its rows are already packed 8 dots per byte, 1 = black — exactly what the printer wants.
 * Made from the logo PDF: magick logo.png -trim -resize 384x -threshold 55% receipt-logo.pbm
 */
let logoCache: { width: number; height: number; data: Buffer } | null | undefined;
function loadLogo(): { width: number; height: number; data: Buffer } | null {
  if (logoCache !== undefined) return logoCache;
  try {
    const file = readFileSync(join(import.meta.dirname, '../../public/img/receipt-logo.pbm'));
    const head = /^P4\s+(\d+)\s+(\d+)\s/.exec(file.subarray(0, 32).toString('latin1'));
    logoCache = head ? { width: Number(head[1]), height: Number(head[2]), data: file.subarray(head[0].length) } : null;
  } catch {
    logoCache = null; // no logo file: the receipt prints without it
  }
  return logoCache;
}

/** Plain text, as the paper will look (used for the preview). */
export function renderText(lines: Line[], width: number): string {
  const out: string[] = [];
  for (const line of lines) {
    if ('logo' in line) { out.push(LOGO_MARK); continue; }
    if ('rule' in line) out.push((line.double ? '=' : line.dots ? '.' : '-').repeat(width));
    else if ('feed' in line) for (let i = 0; i < line.feed; i++) out.push('');
    else {
      const w = line.big ? Math.floor(width / 2) : width;
      let text = line.text.slice(0, w);
      if (line.big) text = text.toUpperCase();
      if (line.align === 'center') text = ' '.repeat(Math.max(0, Math.floor((w - text.length) / 2))) + text;
      if (line.align === 'right') text = ' '.repeat(Math.max(0, w - text.length)) + text;
      // big text is printed double width: show each character twice as wide
      out.push(line.big ? text.split('').join(' ') : text);
    }
  }
  return out.join('\n');
}

const ESC = 0x1b;
const GS = 0x1d;

/** ESC/POS bytes: works with most 58/80 mm thermal printers (Xprinter, Epson TM, Rongta …). */
// ── Azerbaijani letters ──
// Cheap printers (our Xprinter) have no Turkish code page, and they keep only ONE
// "own characters" command (ESC &). So each ticket starts by sending our whole font,
// " " to "~", in one ESC & (public/img/receipt-font.bin, made by
// scripts/make-receipt-font.py). The Azerbaijani letters sit in the places of signs
// receipts never use; printable() (tickets.ts) turns those signs into others first.
export const AZ_SLOTS: Record<string, string> = {
  'ə': '{', 'Ə': '}', 'ş': '[', 'Ş': ']', 'ç': '\\', 'Ç': '^', 'ğ': '_', 'Ğ': '`',
  'ı': '|', 'İ': '~', 'ö': '<', 'Ö': '>', 'ü': ';', 'Ü': '$',
};
const SLOT_CODES = new Set(Object.values(AZ_SLOTS).map((c) => c.charCodeAt(0)));

let fontCache: Buffer | null | undefined;
function loadFont(): Buffer | null {
  if (fontCache !== undefined) return fontCache;
  try {
    const file = readFileSync(join(import.meta.dirname, '../../public/img/receipt-font.bin'));
    fontCache = file.length === 95 * 36 ? file : null;
  } catch {
    fontCache = null; // no font file: the letters print plain (e s c …)
  }
  return fontCache;
}

/** One character → printer byte (Azerbaijani letters as above; anything else unknown → "?") */
function letterByte(ch: string): number {
  const slot = AZ_SLOTS[ch];
  if (slot) return slot.charCodeAt(0);
  const code = ch.charCodeAt(0);
  return code >= 0x20 && code < 0x7f && !SLOT_CODES.has(code) ? code : 0x3f;
}

/**
 * letters: 'az' = real Azerbaijani letters (our own font, see above),
 *          'plain' = e s c g i o u in the printer's own font.
 */
export function encodeEscPos(lines: Line[], width: number, letters: 'az' | 'plain' = 'az'): Buffer {
  const bytes: number[] = [ESC, 0x40, 0x1c, 0x2e]; // initialise; FS . = Chinese characters off
  const push = (...b: number[]) => bytes.push(...b);
  const font = letters === 'az' ? loadFont() : null;
  const text = (s: string) => push(...(font ? [...s].map(letterByte) : [...Buffer.from(toAscii(s), 'ascii')]), 0x0a);
  if (font) {
    push(ESC, 0x26, 3, 0x20, 0x7e);                              // our font for " " … "~", in one go
    for (let i = 0; i < 95; i++) push(12, ...font.subarray(i * 36, i * 36 + 36));
    push(ESC, 0x25, 1);                                          // use it
  }

  for (const line of lines) {
    if ('logo' in line) {
      const logo = loadLogo();
      if (!logo) continue;
      const xBytes = logo.width / 8;
      // centred raster picture: GS v 0, width in bytes, height in dots, then the dots
      push(ESC, 0x61, 1, GS, 0x76, 0x30, 0, xBytes & 0xff, xBytes >> 8, logo.height & 0xff, logo.height >> 8, ...logo.data, 0x0a);
      continue;
    }
    if ('rule' in line) { push(ESC, 0x61, 0, ESC, 0x45, 0, GS, 0x21, 0); text((line.double ? '=' : line.dots ? '.' : '-').repeat(width)); continue; }
    if ('feed' in line) { push(ESC, 0x64, line.feed); continue; }
    push(ESC, 0x61, line.align === 'center' ? 1 : line.align === 'right' ? 2 : 0); // align
    push(ESC, 0x45, line.bold ? 1 : 0);                                            // bold
    push(GS, 0x21, line.big ? 0x11 : line.tall ? 0x01 : 0x00);                    // double size / double height
    text(line.big ? line.text.slice(0, Math.floor(width / 2)) : line.text.slice(0, width));
  }
  push(GS, 0x21, 0, ESC, 0x45, 0, ESC, 0x61, 0);
  if (font) push(ESC, 0x25, 0);   // back to the printer's own font
  push(GS, 0x56, 0x42, 0x00); // feed and cut
  return Buffer.from(bytes);
}

// ══ Sending ═════════════════════════════════════════════════

interface Target {
  mode: PrinterMode;
  target: string;
}

function targetFor(kind: JobKind, s: Settings): Target {
  if (kind === 'bar' && s.barPrinterMode !== 'same') return { mode: s.barPrinterMode, target: s.barPrinterTarget };
  return { mode: s.receiptPrinterMode, target: s.receiptPrinterTarget };
}

function sendNetwork(address: string, data: Buffer): Promise<void> {
  const [host = '', port = '9100'] = address.split(':');
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port: Number(port) });
    socket.setTimeout(5000, () => socket.destroy(new Error('Printer did not answer (timeout).')));
    socket.on('error', reject);
    socket.on('connect', () => socket.end(data, () => resolve()));
  });
}

async function send(target: Target, data: Buffer): Promise<void> {
  if (target.mode === 'preview') return;
  if (target.mode === 'device') {
    try {
      return await writeFile(target.target, data);
    } catch (err) {
      // a shared Windows printer may refuse to be "created"; adding to it works
      if (!target.target.startsWith('\\\\')) throw err;
      return await writeFile(target.target, data, { flag: 'a' });
    }
  }
  return sendNetwork(target.target, data);
}

let busy = false;

/** Sends pending jobs one by one. Called by the server every second. */
export async function processQueue(db: Db): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const settings = getSettings(db);
    const jobs = all<PrintJob>(db, "SELECT * FROM print_jobs WHERE status = 'pending' ORDER BY id LIMIT 10");
    for (const job of jobs) {
      try {
        const lines = JSON.parse(job.body) as Line[];
        await send(targetFor(job.kind, settings), encodeEscPos(lines, settings.paperChars, settings.plainLetters ? 'plain' : 'az'));
        run(db, "UPDATE print_jobs SET status = 'printed', printed_at = datetime('now','localtime'), attempts = attempts + 1, error = NULL WHERE id = ?", job.id);
      } catch (err) {
        run(db, "UPDATE print_jobs SET status = 'failed', attempts = attempts + 1, error = ? WHERE id = ?", (err as Error).message, job.id);
      }
    }
  } finally {
    busy = false;
  }
}

// ══ Report printing ═════════════════════════════════════════

/** Queues an X (open shift, interim) or Z (closed shift) report. */
export function printShiftReport(db: Db, kind: 'X' | 'Z', shiftId: number): void {
  const settings = getSettings(db);
  if (!settings.printReports) throw new UserError('Report printing is turned off in ERP → Settings.');
  const summary = shiftSummary(db, shiftId);
  if (kind === 'Z' && !summary.shift.closed_at) throw new UserError('A Z report is for a closed shift. Use the X report while the shift is open.');
  enqueue(db, kind === 'X' ? 'x_report' : 'z_report', `${kind} report · ${summary.shift.work_day} · Shift ${summary.shift.shift_no}`, shiftReportTicket(kind, summary, settings.paperChars));
}

/** Queues the report of a whole working day: all its shifts together. */
export function printDayReport(db: Db, date: string): void {
  const settings = getSettings(db);
  if (!settings.printReports) throw new UserError('Report printing is turned off in ERP → Settings.');
  const report = dayReport(db, date);
  if (report.shifts.length === 0) throw new UserError('There was no shift on this day.');
  enqueue(db, 'z_report', `Day report · ${date}`, dayReportTicket(report, settings.paperChars));
}

export function printTestPage(db: Db): void {
  const settings = getSettings(db);
  enqueue(db, 'test', 'Test page', testTicket(settings.receiptHeader, settings.paperChars));
}
