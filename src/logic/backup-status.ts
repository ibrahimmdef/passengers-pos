// ─────────────────────────────────────────────────────────────
// LAST BACKUP: did it work, did it reach the USB stick and the mailbox?
//   The backup (npm run backup: every 2 hours, mail twice a day) writes its result
//   to backups/last.json.
//   This file reads it for the ERP: Settings shows it always, the Dashboard only
//   when something is wrong (failed, too old, USB missing, mail not sent).
// ─────────────────────────────────────────────────────────────
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** What scripts/backup.ts writes to last.json */
export interface BackupStatus {
  /** When it ran (ISO time) */
  at: string;
  ok: boolean;
  file?: string;
  size?: number;
  /** "copied", "not set" or "failed: …" */
  usb?: string;
  /** "sent", "sent (without file)", "not set" or "failed: …" — from the last full backup */
  mail?: string;
  /** When the last mail was tried (quick backups send none and keep this) */
  mailAt?: string;
  /** Quick backup (every 2 hours, no mail) */
  quick?: boolean;
  error?: string;
}

export interface BackupView {
  last: BackupStatus | null;
  /** What is wrong, in plain words (empty = all good) */
  problems: string[];
}

/** Full backups run at 14:00 and 02:30 (quick ones every 2 hours), so more than 26 hours
 *  without any means the computer was off or the backup stopped. */
const TOO_OLD_HOURS = 26;

const backupDir = () => resolve(import.meta.dirname, '../..', process.env.BACKUP_DIR ?? 'backups');

export function backupStatus(now = new Date()): BackupView {
  let last: BackupStatus | null = null;
  try {
    last = JSON.parse(readFileSync(join(backupDir(), 'last.json'), 'utf8')) as BackupStatus;
  } catch {
    return { last: null, problems: ['No backup has been made on this computer yet.'] };
  }
  const problems: string[] = [];
  if (!last.ok) problems.push(`The last backup failed: ${last.error ?? 'unknown error'}.`);
  const hours = (now.getTime() - new Date(last.at).getTime()) / 3_600_000;
  if (hours > TOO_OLD_HOURS) problems.push(`The last backup was ${Math.floor(hours / 24)} day(s) ago — is the computer switched off at backup time?`);
  if (last.ok) {
    if (last.usb === 'not set') problems.push('USB copy is not set up (BACKUP_USB_DIR in .env).');
    else if (last.usb?.startsWith('failed')) problems.push('The copy to the USB stick failed — is the USB stick plugged in?');
    if (last.mail === 'not set') problems.push('Backup by mail is not set up (Gmail in .env).');
    else if (last.mail?.startsWith('failed')) problems.push('The backup mail could not be sent — is the internet on?');
  }
  return { last, problems };
}
