// ─────────────────────────────────────────────────────────────
// BACKUP   npm run backup
//   Full backup twice a day (14:00 and 02:30, deploy/passengers-backup.timer).
//   Quick backup every 2 hours (--quick, deploy/passengers-backup-quick.timer):
//   the same full copy of the database, but no mail.
//
//   1. Makes a live copy of the database (safe while the app is running)
//   2. Checks the copy (a damaged copy is never kept)
//   3. Compresses (gzip) and encrypts it with the password
//   4. Saves to backups/, copies to USB, sends by mail (full backup only)
//   5. Prunes old ones. On this computer: full backups — all of the last 30 days
//      + one per month for 12 months; quick ones — the last 2 days.
//      On the USB stick: all backups (quick and full) of the last 7 days.
//   On failure, a warning mail is sent.
//
// Settings live in .env (see .env.example).
// ─────────────────────────────────────────────────────────────
import { DatabaseSync, backup } from 'node:sqlite';
import {
  createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync,
  statSync, unlinkSync, copyFileSync, renameSync, writeFileSync, readFileSync,
} from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { join, resolve, basename } from 'node:path';
import { hostname } from 'node:os';
import { encryptFile } from './crypto.ts';
import { DB_PATH } from '../src/database/db.ts';

// ── settings ──
const env = process.env;
const projectRoot = resolve(import.meta.dirname, '..');
const BACKUP_DIR = resolve(projectRoot, env.BACKUP_DIR ?? 'backups');
const USB_DIR = env.BACKUP_USB_DIR;                 // e.g. /media/kassa/BACKUP/passengers
const KEEP_DAYS = Number(env.BACKUP_KEEP_DAYS ?? 30);
const KEEP_MONTHS = Number(env.BACKUP_KEEP_MONTHS ?? 12);
/** The USB stick is small and only for "the computer died" — it keeps just the last week */
const USB_KEEP_DAYS = Number(env.BACKUP_USB_KEEP_DAYS ?? 7);
const MAIL_SIZE_LIMIT = 20 * 1024 * 1024;           // Gmail allows 25 MB; 20 MB leaves headroom
const MAIL_ENABLED = Boolean(env.SMTP_HOST && env.BACKUP_MAIL_TO);
/** Quick backup: no mail, file name ends in "-q"; on this computer kept QUICK_KEEP_DAYS */
const QUICK = process.argv.includes('--quick');
const QUICK_KEEP_DAYS = 2;

/** Timestamp for file names: "2026-11-18_1430" */
const stamp = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Baku', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
}).format(new Date()).replace(' ', '_').replace(':', '') + (QUICK ? '-q' : '');

const toMb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;

// ── main ──
async function main(): Promise<void> {
  if (!existsSync(DB_PATH)) throw new Error(`Database not found: ${DB_PATH}`);
  mkdirSync(BACKUP_DIR, { recursive: true });

  const copyPath = await makeCheckedCopy();
  const finalPath = await compressAndEncrypt(copyPath);
  const size = statSync(finalPath).size;
  const paidOrders = countPaidOrders();
  console.log(`Backup: ${basename(finalPath)} (${toMb(size)})`);

  const usb = copyToUsb(finalPath);
  // A quick backup sends no mail, so it keeps the result of the last full one
  const before = previousStatus();
  const mail = QUICK ? before.mail : await mailBackup(finalPath, size, usb, paidOrders);
  const mailAt = QUICK ? before.mailAt : new Date().toISOString();
  const removed = removeOldBackups(BACKUP_DIR);

  saveStatus({ ok: true, quick: QUICK, file: basename(finalPath), size, usb, mail, mailAt, removed });
  console.log(`USB: ${usb} · Mail: ${QUICK ? 'none (quick backup)' : mail} · Old backups removed: ${removed}`);
}

/** 1–2: live copy + check. Returns the temp file path. */
async function makeCheckedCopy(): Promise<string> {
  const tempPath = join(BACKUP_DIR, `.tmp-${stamp}.db`);
  const source = new DatabaseSync(DB_PATH, { readOnly: true });
  await backup(source, tempPath);
  source.close();

  const copy = new DatabaseSync(tempPath);
  copy.exec('PRAGMA journal_mode = DELETE'); // make the copy a single file
  const check = copy.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
  copy.close();
  for (const extra of ['-wal', '-shm']) if (existsSync(tempPath + extra)) unlinkSync(tempPath + extra);

  if (check.integrity_check !== 'ok') {
    unlinkSync(tempPath);
    throw new Error(`Backup copy failed the integrity check: ${check.integrity_check}`);
  }
  return tempPath;
}

/** 3: gzip + encryption. Returns the final file path. */
async function compressAndEncrypt(tempPath: string): Promise<string> {
  const gzPath = `${tempPath}.gz`;
  await pipeline(createReadStream(tempPath), createGzip({ level: 9 }), createWriteStream(gzPath));
  unlinkSync(tempPath);

  if (!env.BACKUP_PASSWORD) {
    console.warn('WARNING: BACKUP_PASSWORD is not set, backup is NOT encrypted.');
    const finalPath = join(BACKUP_DIR, `passengers-${stamp}.db.gz`);
    renameSync(gzPath, finalPath);
    return finalPath;
  }
  const finalPath = join(BACKUP_DIR, `passengers-${stamp}.db.gz.enc`);
  encryptFile(gzPath, finalPath, env.BACKUP_PASSWORD);
  unlinkSync(gzPath);
  return finalPath;
}

/** For the mail text: number of paid orders in the live database. */
function countPaidOrders(): number {
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const row = db.prepare("SELECT count(*) AS n FROM orders WHERE status = 'paid'").get() as { n: number };
  db.close();
  return row.n;
}

/** 4a: USB / second disk. */
function copyToUsb(filePath: string): string {
  if (!USB_DIR) return 'not set';
  try {
    mkdirSync(USB_DIR, { recursive: true });
    copyFileSync(filePath, join(USB_DIR, basename(filePath)));
    removeOldBackups(USB_DIR, USB_KEEP_DAYS, 0, USB_KEEP_DAYS);
    return 'copied';
  } catch (err) {
    return `failed: ${(err as Error).message}`;
  }
}

/** 4b: mail. Over 20 MB, sends the info without the file. */
async function mailBackup(filePath: string, size: number, usb: string, paidOrders: number): Promise<string> {
  if (!MAIL_ENABLED) return 'not set';
  const tooBig = size > MAIL_SIZE_LIMIT;
  await sendMail({
    subject: `Passengers backup ${stamp} (${toMb(size)})`,
    text: [
      `Backup ready: ${basename(filePath)}`,
      `Size: ${toMb(size)} · Paid orders in database: ${paidOrders}`,
      `USB: ${usb}`,
      tooBig ? `File is larger than ${toMb(MAIL_SIZE_LIMIT)}, not attached. On the POS computer: ${filePath}` : '',
      `Computer: ${hostname()}`,
    ].filter(Boolean).join('\n'),
    attachments: tooBig ? [] : [{ filename: basename(filePath), path: filePath }],
  });
  return tooBig ? 'sent (without file)' : 'sent';
}

/** 5: prune. Full backups: everything from the last keepDays days + the newest file of each of
 *  the last keepMonths months. Quick backups ("-q"): the last quickKeepDays days.
 *  This computer: full 30 days + 12 months, quick 2 days. USB stick: everything of the last 7 days. */
function removeOldBackups(dir: string, keepDays = KEEP_DAYS, keepMonths = KEEP_MONTHS, quickKeepDays = QUICK_KEEP_DAYS): number {
  const pattern = /^passengers-(\d{4}-\d{2})-(\d{2})_\d{4}(-q)?\.db\.gz(\.enc)?$/;
  const all = readdirSync(dir).filter((f) => pattern.test(f)).sort();
  const ageDays = (f: string) => (Date.now() - new Date(`${f.slice(11, 21)}T00:00:00+04:00`).getTime()) / 86_400_000;
  const isQuick = (f: string) => f.includes('-q.');

  let removed = 0;
  for (const f of all.filter(isQuick)) {
    if (ageDays(f) <= quickKeepDays) continue;
    unlinkSync(join(dir, f));
    removed++;
  }

  const files = all.filter((f) => !isQuick(f));

  const lastOfEachMonth = new Map<string, string>();
  for (const f of files) lastOfEachMonth.set(f.slice(11, 18), f); // "2026-11" → that month's newest file
  const keptMonths = keepMonths > 0 ? [...lastOfEachMonth.keys()].sort().slice(-keepMonths) : [];
  const monthlyKeepers = new Set(keptMonths.map((m) => lastOfEachMonth.get(m)));

  for (const f of files) {
    if (ageDays(f) <= keepDays || monthlyKeepers.has(f)) continue;
    unlinkSync(join(dir, f));
    removed++;
  }
  return removed;
}

// ── helpers ──

interface MailMessage {
  subject: string;
  text: string;
  attachments?: { filename: string; path: string }[];
}

async function sendMail(message: MailMessage): Promise<void> {
  const { default: nodemailer } = await import('nodemailer');
  const port = Number(env.SMTP_PORT ?? 465);
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  });
  await transport.sendMail({ from: env.SMTP_FROM ?? env.SMTP_USER, to: env.BACKUP_MAIL_TO, ...message });
}

/** The last result, so a quick backup can keep the mail result of the last full one. */
function previousStatus(): { mail?: string; mailAt?: string } {
  try {
    return JSON.parse(readFileSync(join(BACKUP_DIR, 'last.json'), 'utf8'));
  } catch {
    return {};
  }
}

/** Result of the last backup: backups/last.json (shown in the ERP: logic/backup-status.ts). */
function saveStatus(status: Record<string, unknown>): void {
  writeFileSync(join(BACKUP_DIR, 'last.json'), JSON.stringify({ at: new Date().toISOString(), ...status }, null, 2));
}

// ── run ──
main().catch(async (err: Error) => {
  console.error('BACKUP FAILED:', err.message);
  try {
    mkdirSync(BACKUP_DIR, { recursive: true });
    saveStatus({ ok: false, error: err.message });
  } catch { /* keep going even if the status can’t be written */ }
  if (MAIL_ENABLED) {
    try {
      await sendMail({ subject: `⚠ Passengers backup FAILED ${stamp}`, text: `Error: ${err.message}\nComputer: ${hostname()}` });
    } catch (mailErr) {
      console.error('Warning mail could not be sent either:', (mailErr as Error).message);
    }
  }
  process.exit(1);
});
