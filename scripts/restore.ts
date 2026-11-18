// ─────────────────────────────────────────────────────────────
// RESTORING A BACKUP
//   npm run restore -- backups/passengers-2026-11-18_1430.db.gz.enc restored.db
//
// Does NOT overwrite the live database — creates a new file and checks it.
// If all is well: stop the app and put the file in place of data/passengers.db.
// ─────────────────────────────────────────────────────────────
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { decryptBuffer } from './crypto.ts';

const [inputPath, outputPath] = process.argv.slice(2);

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

if (!inputPath || !outputPath) stop('Usage: npm run restore -- <backup file> <output.db>');
if (existsSync(outputPath)) stop(`${outputPath} already exists. Choose another name.`);

let data: Buffer = readFileSync(inputPath);
if (inputPath.endsWith('.enc')) {
  if (!process.env.BACKUP_PASSWORD) stop('BACKUP_PASSWORD is needed (in .env or the environment).');
  try {
    data = decryptBuffer(data, process.env.BACKUP_PASSWORD);
  } catch (err) {
    stop((err as Error).message);
  }
}
writeFileSync(outputPath, gunzipSync(data));

const db = new DatabaseSync(outputPath, { readOnly: true });
const check = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
const summary = db.prepare("SELECT count(*) AS n, max(paid_at) AS last FROM orders WHERE status = 'paid'").get() as
  { n: number; last: string | null };
db.close();

console.log(`Restored: ${outputPath} · check: ${check.integrity_check} · ${summary.n} paid orders · last: ${summary.last ?? '—'}`);
