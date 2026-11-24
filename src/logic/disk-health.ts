// ─────────────────────────────────────────────────────────────
// DISK HEALTH: is the disk that holds the database starting to fail?
//   Once a day scripts/disk-check.ts asks the disk itself (smartctl, needs root)
//   and writes the answer to backups/disk.json. This file turns the disk's
//   numbers into plain warnings and reads them back for the ERP:
//   Settings → Backup shows it always, the Dashboard only when something is wrong.
// ─────────────────────────────────────────────────────────────
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** What scripts/disk-check.ts writes to disk.json */
export interface DiskStatus {
  /** When it was checked (ISO time) */
  at: string;
  /** e.g. /dev/sda */
  device?: string;
  model?: string;
  /** How many hours the disk has been switched on in its life */
  hours?: number;
  /** What is wrong with the disk, in plain words (empty = healthy) */
  problems: string[];
  /** The check itself could not run (smartctl missing, disk does not answer…) */
  error?: string;
}

export interface DiskView {
  last: DiskStatus | null;
  problems: string[];
}

/** The check runs every day, so more than 3 days without one means it stopped running. */
const TOO_OLD_DAYS = 3;

/** The part of `smartctl --json -H -A` we look at */
interface Smart {
  model_name?: string;
  smart_status?: { passed?: boolean };
  power_on_time?: { hours?: number };
  ata_smart_attributes?: { table?: { id: number; raw?: { value?: number } }[] };
  nvme_smart_health_information_log?: { critical_warning?: number; media_errors?: number; percentage_used?: number };
}

/** Turns the disk's own report into warnings. Pure, so it can be tested. */
export function readSmart(smart: Smart): { model?: string; hours?: number; problems: string[] } {
  const problems: string[] = [];
  const raw = (id: number) => smart.ata_smart_attributes?.table?.find((a) => a.id === id)?.raw?.value ?? 0;
  const nvme = smart.nvme_smart_health_information_log;

  if (smart.smart_status?.passed === false) problems.push('The disk says it is failing. Make sure the USB backup is fresh and replace the disk soon.');
  const replaced = raw(5);        // Reallocated sectors: worn spots the disk already swapped out
  const pending = raw(197);       // Current pending sectors: spots it can't read right now
  const lost = raw(198);          // Offline uncorrectable: spots it could not read at all
  if (replaced > 0) problems.push(`The disk has ${replaced} worn-out spot(s) — it is starting to wear out.`);
  if (pending + lost > 0) problems.push(`The disk has ${pending + lost} spot(s) it can't read — it may fail soon.`);
  if (nvme?.critical_warning) problems.push('The disk reports a critical warning — replace it soon.');
  if (nvme?.media_errors) problems.push(`The disk had ${nvme.media_errors} read/write error(s).`);
  if ((nvme?.percentage_used ?? 0) >= 90) problems.push(`The disk is ${nvme!.percentage_used}% worn out.`);

  return { model: smart.model_name, hours: smart.power_on_time?.hours, problems };
}

const diskFile = () => join(resolve(import.meta.dirname, '../..', process.env.BACKUP_DIR ?? 'backups'), 'disk.json');

/** For the ERP. No file yet (not installed, or a computer without the check) = no warning. */
export function diskStatus(now = new Date()): DiskView {
  let last: DiskStatus;
  try {
    last = JSON.parse(readFileSync(diskFile(), 'utf8')) as DiskStatus;
  } catch {
    return { last: null, problems: [] };
  }
  const problems = [...last.problems];
  if (last.error) problems.push(`The disk check could not run: ${last.error}.`);
  const days = (now.getTime() - new Date(last.at).getTime()) / 86_400_000;
  if (days > TOO_OLD_DAYS) problems.push(`The disk has not been checked for ${Math.floor(days)} days.`);
  return { last, problems };
}
