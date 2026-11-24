// ─────────────────────────────────────────────────────────────
// PRINTING: a queue + ESC/POS for thermal printers
//
//   • enqueue() only writes a job to the database (inside the sale's
//     transaction), so a sale never waits for or fails because of paper.
//   • The server runs processQueue() every second: it sends pending jobs.
//   • Printer connection (ERP → Settings):
//       preview → nothing is sent; the job shows up in ERP → Settings
//       device  → USB printer file, e.g. /dev/usb/lp0
//       network → network printer, e.g. 192.168.1.50:9100
//   • A failed job stays "failed" until someone presses Retry.
// ─────────────────────────────────────────────────────────────
import { writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { connect } from 'node:net';
import { type Db, one, all, run } from '../database/db.ts';
import { getSettings, type Settings, type PrinterMode } from './settings.ts';
import { shiftReportTicket, testTicket, toAscii, type Line, type Ticket } from './tickets.ts';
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
// Most thermal printers have the Turkish code page PC857 (ESC t 13): ş ç ğ ı İ ö ü are there.
// ə is not in any code page, so we teach the printer our own ə and Ə (12 x 24 dots, font A)
// in place of "{" and "}" (receipts never use them; printable() turns them into "( )").
const CP857: Record<string, number> = {
  'Ç': 0x80, 'ü': 0x81, 'ç': 0x87, 'ı': 0x8d, 'ö': 0x94, 'İ': 0x98, 'Ö': 0x99, 'Ü': 0x9a, 'Ş': 0x9e, 'ş': 0x9f, 'Ğ': 0xa6, 'ğ': 0xa7,
};
const SCHWA = 0x7b;   // "{" prints as ə
const SCHWA_CAP = 0x7d; // "}" prints as Ə
/** 12 columns x 3 bytes (24 dots, top to bottom), drawn from DejaVu Sans Mono */
const SCHWA_DOTS = [0, 0, 0, 0, 14, 0, 0, 143, 128, 1, 136, 192, 1, 136, 192, 1, 136, 192, 1, 136, 192, 1, 136, 192, 0, 255, 128, 0, 127, 0, 0, 0, 0, 0, 0, 0];
const SCHWA_CAP_DOTS = [0, 0, 0, 0, 60, 0, 0, 63, 128, 12, 49, 128, 12, 48, 192, 12, 48, 192, 12, 48, 192, 12, 48, 192, 7, 255, 128, 3, 255, 0, 0, 0, 0, 0, 0, 0];

/** One character → printer byte (Azerbaijani letters as above; anything else unknown → "?") */
function letterByte(ch: string): number {
  if (ch === 'ə') return SCHWA;
  if (ch === 'Ə') return SCHWA_CAP;
  const code = ch.charCodeAt(0);
  return CP857[ch] ?? (code >= 0x20 && code < 0x7f && code !== SCHWA && code !== SCHWA_CAP ? code : 0x3f);
}

/**
 * letters: 'az' = real Azerbaijani letters (Turkish code page + our ə),
 *          'plain' = e s c g i o u (for a printer that prints the letters wrong).
 */
export function encodeEscPos(lines: Line[], width: number, letters: 'az' | 'plain' = 'az'): Buffer {
  const bytes: number[] = [ESC, 0x40]; // initialise
  const push = (...b: number[]) => bytes.push(...b);
  const text = (s: string) => push(...(letters === 'az' ? [...s].map(letterByte) : [...Buffer.from(toAscii(s), 'ascii')]), 0x0a);
  if (letters === 'az') {
    push(ESC, 0x74, 13);                                         // code page PC857 (Turkish)
    push(ESC, 0x26, 3, SCHWA, SCHWA, 12, ...SCHWA_DOTS);         // define ə
    push(ESC, 0x26, 3, SCHWA_CAP, SCHWA_CAP, 12, ...SCHWA_CAP_DOTS); // define Ə
    push(ESC, 0x25, 1);                                          // use the defined characters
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
    push(ESC, 0x45, line.bold ? 1 : 0, ESC, 0x47, line.bold ? 1 : 0);              // bold + double strike (darker)
    push(GS, 0x21, line.big ? 0x11 : line.tall ? 0x01 : 0x00);                    // double size / double height
    text(line.big ? line.text.slice(0, Math.floor(width / 2)) : line.text.slice(0, width));
  }
  push(GS, 0x21, 0, ESC, 0x45, 0, ESC, 0x47, 0, ESC, 0x61, 0);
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
  if (target.mode === 'device') return writeFile(target.target, data);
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
  enqueue(db, kind === 'X' ? 'x_report' : 'z_report', `${kind} report · Shift #${shiftId}`, shiftReportTicket(kind, summary, settings.paperChars));
}

export function printTestPage(db: Db): void {
  const settings = getSettings(db);
  enqueue(db, 'test', 'Test page', testTicket(settings.receiptHeader, settings.paperChars));
}
