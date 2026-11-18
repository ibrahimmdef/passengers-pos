// ─────────────────────────────────────────────────────────────
// BACKUP   npm run backup   (gündə 2 dəfə avtomatik: deploy/passengers-backup.timer)
//
//   1. Bazanın canlı surətini çıxarır (proqram işləyərkən də düzgündür)
//   2. Surəti yoxlayır (zədəli surət saxlanılmır)
//   3. Sıxır (gzip) və parolla şifrələyir
//   4. backups/ qovluğuna yazır, USB-yə kopyalayır, mailə göndərir
//   5. Köhnələri silir: son 30 gün hamısı + son 12 ayın hər birindən 1 dənə qalır
//   Alınmasa — xəbərdarlıq maili gedir.
//
// Ayarlar .env faylındadır (.env.example-a baxın).
// ─────────────────────────────────────────────────────────────
import { DatabaseSync, backup } from 'node:sqlite';
import {
  createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync,
  statSync, unlinkSync, copyFileSync, renameSync, writeFileSync,
} from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { join, resolve, basename } from 'node:path';
import { hostname } from 'node:os';
import { encryptFile } from './crypto.ts';
import { DB_PATH } from '../src/database/db.ts';

// ── ayarlar ──
const env = process.env;
const projectRoot = resolve(import.meta.dirname, '..');
const BACKUP_DIR = resolve(projectRoot, env.BACKUP_DIR ?? 'backups');
const USB_DIR = env.BACKUP_USB_DIR;                 // məs. /media/kassa/BACKUP/passengers
const KEEP_DAYS = Number(env.BACKUP_KEEP_DAYS ?? 30);
const KEEP_MONTHS = Number(env.BACKUP_KEEP_MONTHS ?? 12);
const MAIL_SIZE_LIMIT = 20 * 1024 * 1024;           // Gmail limiti 25 MB, ehtiyatla 20 MB
const MAIL_ENABLED = Boolean(env.SMTP_HOST && env.BACKUP_MAIL_TO);

/** Fayl adı üçün vaxt: "2026-11-18_1430" */
const stamp = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Baku', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
}).format(new Date()).replace(' ', '_').replace(':', '');

const toMb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;

// ── əsas iş ──
async function main(): Promise<void> {
  if (!existsSync(DB_PATH)) throw new Error(`Database not found: ${DB_PATH}`);
  mkdirSync(BACKUP_DIR, { recursive: true });

  const copyPath = await makeCheckedCopy();
  const finalPath = await compressAndEncrypt(copyPath);
  const size = statSync(finalPath).size;
  const paidOrders = countPaidOrders();
  console.log(`Backup: ${basename(finalPath)} (${toMb(size)})`);

  const usb = copyToUsb(finalPath);
  const mail = await mailBackup(finalPath, size, usb, paidOrders);
  const removed = removeOldBackups(BACKUP_DIR);

  saveStatus({ ok: true, file: basename(finalPath), size, usb, mail, removed });
  console.log(`USB: ${usb} · Mail: ${mail} · Old backups removed: ${removed}`);
}

/** 1–2: canlı surət + yoxlama. Müvəqqəti faylın yolunu qaytarır. */
async function makeCheckedCopy(): Promise<string> {
  const tempPath = join(BACKUP_DIR, `.tmp-${stamp}.db`);
  const source = new DatabaseSync(DB_PATH, { readOnly: true });
  await backup(source, tempPath);
  source.close();

  const copy = new DatabaseSync(tempPath);
  copy.exec('PRAGMA journal_mode = DELETE'); // surət tək fayl olsun
  const check = copy.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
  copy.close();
  for (const extra of ['-wal', '-shm']) if (existsSync(tempPath + extra)) unlinkSync(tempPath + extra);

  if (check.integrity_check !== 'ok') {
    unlinkSync(tempPath);
    throw new Error(`Backup copy failed the integrity check: ${check.integrity_check}`);
  }
  return tempPath;
}

/** 3: gzip + şifrə. Son faylın yolunu qaytarır. */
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

/** Mail mətni üçün: canlı bazadakı ödənilmiş çek sayı. */
function countPaidOrders(): number {
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const row = db.prepare("SELECT count(*) AS n FROM orders WHERE status = 'paid'").get() as { n: number };
  db.close();
  return row.n;
}

/** 4a: USB / ikinci disk. */
function copyToUsb(filePath: string): string {
  if (!USB_DIR) return 'not set';
  try {
    mkdirSync(USB_DIR, { recursive: true });
    copyFileSync(filePath, join(USB_DIR, basename(filePath)));
    removeOldBackups(USB_DIR);
    return 'copied';
  } catch (err) {
    return `failed: ${(err as Error).message}`;
  }
}

/** 4b: mail. 20 MB-dan böyükdürsə faylsız, yalnız məlumat göndərir. */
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

/** 5: köhnələri sil. Son KEEP_DAYS günün hamısı + son KEEP_MONTHS ayın hər birindən ən sonuncusu qalır. */
function removeOldBackups(dir: string): number {
  const pattern = /^passengers-(\d{4}-\d{2})-(\d{2})_\d{4}\.db\.gz(\.enc)?$/;
  const files = readdirSync(dir).filter((f) => pattern.test(f)).sort();

  const lastOfEachMonth = new Map<string, string>();
  for (const f of files) lastOfEachMonth.set(f.slice(11, 18), f); // "2026-11" → həmin ayın son faylı
  const keptMonths = [...lastOfEachMonth.keys()].sort().slice(-KEEP_MONTHS);
  const monthlyKeepers = new Set(keptMonths.map((m) => lastOfEachMonth.get(m)));

  let removed = 0;
  for (const f of files) {
    const day = new Date(`${f.slice(11, 21)}T00:00:00+04:00`);
    const ageDays = (Date.now() - day.getTime()) / 86_400_000;
    if (ageDays <= KEEP_DAYS || monthlyKeepers.has(f)) continue;
    unlinkSync(join(dir, f));
    removed++;
  }
  return removed;
}

// ── köməkçilər ──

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

/** Son backup-ın nəticəsi: backups/last.json (sonra admin paneldə göstəriləcək). */
function saveStatus(status: Record<string, unknown>): void {
  writeFileSync(join(BACKUP_DIR, 'last.json'), JSON.stringify({ at: new Date().toISOString(), ...status }, null, 2));
}

// ── işə sal ──
main().catch(async (err: Error) => {
  console.error('BACKUP FAILED:', err.message);
  try {
    mkdirSync(BACKUP_DIR, { recursive: true });
    saveStatus({ ok: false, error: err.message });
  } catch { /* status yazılmasa da davam */ }
  if (MAIL_ENABLED) {
    try {
      await sendMail({ subject: `⚠ Passengers backup FAILED ${stamp}`, text: `Error: ${err.message}\nComputer: ${hostname()}` });
    } catch (mailErr) {
      console.error('Warning mail could not be sent either:', (mailErr as Error).message);
    }
  }
  process.exit(1);
});
