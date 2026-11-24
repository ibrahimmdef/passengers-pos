// ─────────────────────────────────────────────────────────────
// POS SCREEN ON THE CAFÉ COMPUTER: close it, so the admin can use the desktop.
//   The POS screen is kept open by deploy/kiosk.sh: if the browser is closed, it
//   opens again. "Close POS screen" (ERP → Settings, admin only) leaves a small
//   file, data/kiosk-closed; kiosk.sh sees it, closes the browser and does not
//   open it again until the file is gone — the "Passengers POS" icon on the
//   desktop removes it, and so does restarting the computer.
// ─────────────────────────────────────────────────────────────
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DB_PATH } from '../database/db.ts';

/** Next to the database: /opt/passengers-pos/data/kiosk-closed on the café computer */
export const KIOSK_CLOSED_FILE = join(dirname(DB_PATH), 'kiosk-closed');

export function closeKiosk(): void {
  writeFileSync(KIOSK_CLOSED_FILE, new Date().toISOString());
}
