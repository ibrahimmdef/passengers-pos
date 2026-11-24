// ─────────────────────────────────────────────────────────────
// DISK CHECK   sudo node scripts/disk-check.ts   (once a day: deploy/passengers-disk.timer)
//
//   1. Finds the disk the database is on (e.g. /dev/sda)
//   2. Asks the disk how it is (smartctl, from the smartmontools package — needs root)
//   3. Writes the answer to backups/disk.json; the ERP shows it (src/logic/disk-health.ts)
// ─────────────────────────────────────────────────────────────
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DB_PATH } from '../src/database/db.ts';
import { readSmart, type DiskStatus } from '../src/logic/disk-health.ts';

const BACKUP_DIR = resolve(import.meta.dirname, '..', process.env.BACKUP_DIR ?? 'backups');

/** Runs a command and returns what it printed (smartctl also prints on a non-zero exit code). */
function run(cmd: string, args: string[]): string {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  if (r.error) throw new Error(`${cmd} is not installed`);
  return r.stdout.trim();
}

/** The whole disk under the database folder: /dev/sda2 → /dev/sda */
function databaseDisk(): string {
  const partition = run('findmnt', ['-no', 'SOURCE', '--target', dirname(DB_PATH)]).replace(/\[.*\]$/, '');
  const parent = run('lsblk', ['-no', 'PKNAME', partition]).split('\n')[0];
  return parent ? `/dev/${parent}` : partition;
}

let status: DiskStatus;
try {
  const device = databaseDisk();
  const out = run('smartctl', ['--json', '-i', '-H', '-A', device]);
  const smart = JSON.parse(out);
  if (!smart.smart_status && !smart.ata_smart_attributes && !smart.nvme_smart_health_information_log) {
    const why = smart.smartctl?.messages?.[0]?.string as string | undefined;
    throw new Error(why ?? `${device} does not report its health`);
  }
  status = { at: new Date().toISOString(), device, ...readSmart(smart) };
} catch (err) {
  status = { at: new Date().toISOString(), problems: [], error: (err as Error).message };
}

mkdirSync(BACKUP_DIR, { recursive: true });
writeFileSync(join(BACKUP_DIR, 'disk.json'), JSON.stringify(status, null, 2));
console.log(status.error ?? (status.problems.length ? status.problems.join('\n') : `${status.device}: healthy`));
