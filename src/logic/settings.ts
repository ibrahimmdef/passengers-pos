// ─────────────────────────────────────────────────────────────
// SETTINGS (ERP → Settings)
// Printing, receipt text, and which ERP menu items are shown.
// Stored as key/value text. Every setting has a default here,
// so a fresh database works without any setup.
// ─────────────────────────────────────────────────────────────
import { type Db, all, run } from '../database/db.ts';
import { UserError } from './errors.ts';
import type { Language } from '../lang/index.ts';

export type PrinterMode = 'preview' | 'device' | 'network';

export interface Settings {
  /** Print a ticket at the bar when an order is sent */
  printBar: boolean;
  /** Print a receipt for the guest after payment */
  printReceipt: boolean;
  /** Print the Passengers logo (public/img/receipt-logo.pbm) at the top of the receipt and the bill */
  printLogo: boolean;
  /** Allow printing X and Z reports */
  printReports: boolean;

  /** preview = show in ERP only, device = USB (/dev/usb/lp0), network = IP:9100 */
  receiptPrinterMode: PrinterMode;
  receiptPrinterTarget: string;
  /** Bar tickets go to their own printer, or the receipt printer when "same" */
  barPrinterMode: PrinterMode | 'same';
  barPrinterTarget: string;
  /** Print ə ş ç … as e s c (for a printer without the Turkish code page) */
  plainLetters: boolean;
  /** Characters per line: 48 for 80 mm paper, 32 for 58 mm */
  paperChars: 48 | 32;

  receiptHeader: string;
  receiptFooter: string;

  /** Language of the screens and reports: src/lang (the guest receipt is always Azerbaijani) */
  language: Language;

  /** ERP menu items you don't want to see, comma separated ("usage,log") */
  hiddenMenu: string;
}

export const DEFAULT_SETTINGS: Settings = {
  printBar: true,
  printReceipt: true,
  printLogo: true,
  printReports: true,
  receiptPrinterMode: 'preview',
  // USB printer: the file on Linux, the shared printer on Windows (deploy/windows/install.ps1)
  receiptPrinterTarget: process.platform === 'win32' ? '\\\\localhost\\XP80' : '/dev/usb/lp0',
  barPrinterMode: 'same',
  barPrinterTarget: '',
  plainLetters: false,
  paperChars: 48,
  // the logo already says PASSENGERS · Coffeeshop & Cosmic Station, so the text is only the address
  receiptHeader: 'Bakı, 9-cu mikrorayon, Mir Cəlal küç. 103a',
  receiptFooter: 'Bizimlə səyahət etdiyiniz üçün təşəkkürlər!\nFiskal çek deyil',
  language: 'en',
  hiddenMenu: '',
};

type Key = keyof Settings;
const BOOLEANS: Key[] = ['printBar', 'printReceipt', 'printLogo', 'printReports', 'plainLetters'];

export function getSettings(db: Db): Settings {
  const stored = new Map(all<{ key: string; value: string }>(db, 'SELECT key, value FROM settings').map((r) => [r.key, r.value]));
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as Key[]) {
    const v = stored.get(key);
    if (v === undefined) continue;
    if (BOOLEANS.includes(key)) out[key] = v === '1';
    else if (key === 'paperChars') out[key] = v === '32' ? 32 : 48;
    else if (key === 'language') out[key] = v === 'az' ? 'az' : 'en';
    else out[key] = v;
  }
  return out as unknown as Settings;
}

const isMode = (v: string): v is PrinterMode => v === 'preview' || v === 'device' || v === 'network';

/** Saves the given settings (others stay as they are), after checking them. */
export function saveSettings(db: Db, changes: Partial<Settings>): void {
  if (changes.receiptPrinterMode !== undefined && !isMode(changes.receiptPrinterMode)) throw new UserError('Choose how the receipt printer is connected.');
  if (changes.barPrinterMode !== undefined && changes.barPrinterMode !== 'same' && !isMode(changes.barPrinterMode)) throw new UserError('Choose how the bar printer is connected.');
  if (changes.language !== undefined && changes.language !== 'en' && changes.language !== 'az') throw new UserError('Choose a language.');
  checkTarget(changes.receiptPrinterMode, changes.receiptPrinterTarget);
  checkTarget(changes.barPrinterMode, changes.barPrinterTarget);

  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined || !(key in DEFAULT_SETTINGS)) continue;
    const text = typeof value === 'boolean' ? (value ? '1' : '0') : String(value);
    run(db, 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, text);
  }
}

function checkTarget(mode: string | undefined, target: string | undefined): void {
  // Linux: the USB printer file. Windows: the printer shared under a short name (\\localhost\XP80)
  if (mode === 'device' && !/^(\/dev\/|\\\\)/.test(target ?? '')) throw new UserError('USB printer path should look like /dev/usb/lp0 (Linux) or \\\\localhost\\XP80 (Windows).');
  if (mode === 'network' && !/^[\w.-]+(:\d{1,5})?$/.test(target ?? '')) throw new UserError('Network printer should look like 192.168.1.50 or 192.168.1.50:9100.');
}
