// ─────────────────────────────────────────────────────────────
// ERP SCREEN: SETTINGS  (address: /admin/settings)
//   • Printing on/off: bar tickets, guest receipts, X/Z reports
//   • Printer connection: preview / USB / network, paper width
//   • Receipt header and footer text
//   • Test print, and the latest print jobs (with a paper preview)
//   • Menu: tick what you want to see in the ERP menu (Dashboard and Settings always stay)
//   • Larger text: the ERP bigger on this computer only
// ─────────────────────────────────────────────────────────────
import { LANGUAGES } from '../../lang/index.ts';
import { html, type SafeHtml } from '../html.ts';
import { adminPage, emptyState, MENU, ALWAYS_SHOWN, type Flash } from './layout.ts';
import type { Settings } from '../../logic/settings.ts';
import type { PrintJob } from '../../logic/printing.ts';
import type { Line } from '../../logic/tickets.ts';
import type { BackupView } from '../../logic/backup-status.ts';
import type { DiskView } from '../../logic/disk-health.ts';

const KIND: Record<PrintJob['kind'], string> = {
  bar: 'Bar ticket', receipt: 'Receipt', bill: 'Guest bill', x_report: 'X report', z_report: 'Z report', test: 'Test page',
};

function toggle(name: string, label: string, hint: string, on: boolean): SafeHtml {
  return html`
  <label class="p-check">
    <span><span class="t-body">${label}</span><br><span class="p-field__hint">${hint}</span></span>
    <input type="hidden" name="${name}" value="off">
    <input class="p-switch" type="checkbox" name="${name}" value="on" ${on ? 'checked' : ''}>
  </label>`;
}

function modeSelect(name: string, value: string, withSame: boolean): SafeHtml {
  const options: [string, string][] = [
    ...(withSame ? [['same', 'Same printer as receipts'] as [string, string]] : []),
    ['preview', 'Preview only (no printer yet)'],
    ['device', 'USB printer'],
    ['network', 'Network printer (IP)'],
  ];
  return html`
  <select class="p-select" id="${name}" name="${name}">
    ${options.map(([v, label]) => html`<option value="${v}" ${v === value ? 'selected' : ''}>${label}</option>`)}
  </select>`;
}

/** The ticket as it looks on paper: logo, big / tall / bold lines, rules. */
function paper(lines: Line[], width: number): SafeHtml {
  return html`<div class="p-paper" style="width:calc(${width}ch + 2 * var(--s4))">${lines.map((l) => {
    if ('logo' in l) return html`<img class="p-paper__logo" src="/img/receipt-logo.png" alt="Passengers logo">`;
    if ('rule' in l) return html`<div class="p-paper__line">${(l.double ? '=' : l.dots ? '.' : '-').repeat(width)}</div>`;
    if ('feed' in l) return Array.from({ length: l.feed }, () => html`<div class="p-paper__line"> </div>`);
    const cls = `p-paper__line${l.big ? ' is-big' : ''}${l.tall ? ' is-tall' : ''}${l.bold ? ' is-bold' : ''}`;
    return html`<div class="${cls}" style="text-align:${l.align ?? 'left'}">${l.text.slice(0, l.big ? Math.floor(width / 2) : width)}</div>`;
  })}</div>`;
}

/** "copied" → Copied; "not set" → Not set up; "failed: …" → Failed */
function backupPart(value: string | undefined): SafeHtml {
  if (!value || value === 'not set') return html`<span class="p-badge">Not set up</span>`;
  if (value.startsWith('failed')) return html`<span class="p-badge p-badge--danger" title="${value}">Failed</span>`;
  return html`<span class="p-badge p-badge--ready">${value[0]!.toUpperCase()}${value.slice(1)}</span>`;
}

const bakuTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Baku', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Disk row: Healthy / Needs a look / Not checked, with the disk's age */
function diskRow(d: DiskView): SafeHtml {
  if (!d.last) return html`<tr><td>Disk health</td><td class="r"><span class="p-badge">Not checked</span></td></tr>`;
  const age = d.last.hours ? html` · ${Math.round(d.last.hours / 24)} days switched on` : '';
  const badge = d.problems.length
    ? html`<span class="p-badge p-badge--danger">Needs a look</span>`
    : html`<span class="p-badge p-badge--ready">Healthy</span>`;
  return html`<tr><td>Disk health</td><td class="r"><span class="t-secondary">${bakuTime(d.last.at)}${age}</span> ${badge}</td></tr>`;
}

function backupSection(b: BackupView, d: DiskView): SafeHtml {
  const at = b.last ? bakuTime(b.last.at) : '';
  const problems = [...d.problems, ...b.problems];
  return html`
    <section class="p-section" id="backup">
      <h2>Backup</h2>
      <span class="p-field__hint">Every 2 hours the database is copied, locked with the backup password and put on the USB stick. Twice a day (14:00 and 02:30) it is also sent by mail. Once a day the disk is checked for wear.</span>
      <div class="p-table-wrap">
        <table class="p-table p-table--compact">
          <tbody>
            ${b.last ? html`
            <tr><td>Last backup</td><td class="r">${at} ${b.last.ok ? html`<span class="p-badge p-badge--ready">OK</span>` : html`<span class="p-badge p-badge--danger">Failed</span>`}</td></tr>
            ${b.last.ok ? html`
            <tr><td>File</td><td class="r t-secondary">${b.last.file} · ${((b.last.size ?? 0) / 1024 / 1024).toFixed(1)} MB</td></tr>
            <tr><td>USB stick</td><td class="r">${backupPart(b.last.usb)}</td></tr>
            <tr><td>Mail</td><td class="r">${b.last.mailAt ? html`<span class="t-secondary">${bakuTime(b.last.mailAt)}</span> ` : ''}${backupPart(b.last.mail)}</td></tr>` : html`
            <tr><td>Error</td><td class="r">${b.last.error ?? ''}</td></tr>`}` : ''}
            ${diskRow(d)}
          </tbody>
        </table>
      </div>
      ${problems.length ? html`<div class="p-notice" style="display:grid;gap:var(--s1)">${problems.map((p) => html`<span>${p}</span>`)}</div>` : ''}
    </section>`;
}

export function settingsScreen(s: Settings, jobs: (PrintJob & { lines: Line[] })[], backup: BackupView, disk: DiskView, flash: Flash | null): SafeHtml {
  const hidden = new Set(s.hiddenMenu.split(','));
  return adminPage({
    title: 'Settings',
    section: 'settings',
    subtitle: 'Language, printing, receipts, menu and text size.',
    flash,
    body: html`
    <form class="p-form p-form--wide" method="post" action="/admin/settings/language" hx-boost="false">
      <h2 class="t-title3" style="margin:0">${s.language === 'en' ? 'Language · Dil' : 'Language'}</h2>
      <div class="p-choices">
        ${LANGUAGES.map((l) => html`
        <label class="p-choice"><input type="radio" name="language" value="${l.id}" ${s.language === l.id ? 'checked' : ''}><span lang="${l.id}">${l.label}</span></label>`)}
      </div>
      <span class="p-field__hint">For the POS and the ERP on every computer, and for bar tickets and reports on paper. The guest receipt is always in Azerbaijani. Names you typed (products, notes) stay as they are; only common words like Table, Terrace and Extra are translated.</span>
      <div class="p-form__actions"><button class="p-btn p-btn--filled">Save language</button></div>
    </form>

    <form class="p-form p-form--wide" method="post" action="/admin/settings">
      <h2 class="t-title3" style="margin:0">What to print</h2>
      ${toggle('printBar', 'Bar tickets', '“Send to bar” prints new items for the barista. Paying sends anything not sent yet. Cancelled items print a CANCEL ticket.', s.printBar)}
      ${toggle('printReceipt', 'Guest receipt', 'Prints a receipt after each payment.', s.printReceipt)}
      ${toggle('printLogo', 'Logo on receipts', 'The Passengers logo at the top of the receipt and the bill. Off: the first line of the text below is printed large instead.', s.printLogo)}
      ${toggle('printReports', 'X and Z reports', 'Allows printing the X report (open shift) and Z report (closed shift). Z is never printed automatically.', s.printReports)}

      <h2 class="t-title3" style="margin:var(--s3) 0 0">Receipt printer</h2>
      <div class="p-form__row">
        <div class="p-field"><label for="receiptPrinterMode">Connection</label>${modeSelect('receiptPrinterMode', s.receiptPrinterMode, false)}</div>
        <div class="p-field">
          <label for="receiptPrinterTarget">USB path or IP address</label>
          <input class="p-input num" id="receiptPrinterTarget" name="receiptPrinterTarget" value="${s.receiptPrinterTarget}" placeholder="/dev/usb/lp0, \\\\localhost\\XP80 (Windows) or 192.168.1.50:9100">
        </div>
      </div>

      <h2 class="t-title3" style="margin:var(--s3) 0 0">Bar printer</h2>
      <div class="p-form__row">
        <div class="p-field"><label for="barPrinterMode">Connection</label>${modeSelect('barPrinterMode', s.barPrinterMode, true)}</div>
        <div class="p-field">
          <label for="barPrinterTarget">USB path or IP address</label>
          <input class="p-input num" id="barPrinterTarget" name="barPrinterTarget" value="${s.barPrinterTarget}" placeholder="only if it is a second printer">
        </div>
      </div>

      <div class="p-field">
        <label for="paperChars">Paper</label>
        <select class="p-select" id="paperChars" name="paperChars">
          <option value="48" ${s.paperChars === 48 ? 'selected' : ''}>80 mm (48 characters per line)</option>
          <option value="32" ${s.paperChars === 32 ? 'selected' : ''}>58 mm (32 characters per line)</option>
        </select>
      </div>
      ${toggle('plainLetters', 'Plain letters', 'Prints ə, ş, ç, ğ, ı, ö, ü as e, s, c, g, i, o, u. Turn on only if the printer prints these letters wrong.', s.plainLetters)}

      <h2 class="t-title3" style="margin:var(--s3) 0 0">Receipt text</h2>
      <div class="p-field">
        <label for="receiptHeader">Top, under the logo (address, phone…)</label>
        <textarea class="p-input p-textarea" id="receiptHeader" name="receiptHeader" rows="3">${s.receiptHeader}</textarea>
      </div>
      <div class="p-field">
        <label for="receiptFooter">Bottom</label>
        <textarea class="p-input p-textarea" id="receiptFooter" name="receiptFooter" rows="2">${s.receiptFooter}</textarea>
        <span class="p-field__hint">Azerbaijani letters (ə, ş, ç…) are printed as they are. ₼ is printed as AZN.</span>
      </div>

      <div class="p-form__actions">
        <button class="p-btn p-btn--filled">Save settings</button>
      </div>
    </form>

    <form class="p-form p-form--wide" method="post" action="/admin/settings/menu">
      <h2 class="t-title3" style="margin:0">Menu</h2>
      <span class="p-field__hint">Untick what you don’t need — it disappears from the menu on the left. Nothing is deleted; tick it again to bring it back.</span>
      ${MENU.map((g) => html`
      <div class="p-field">
        <span>${g.group}</span>
        <div class="p-choices">
          ${g.items.filter((i) => !ALWAYS_SHOWN.includes(i.id)).map((i) => html`
          <label class="p-choice"><input type="checkbox" name="show" value="${i.id}" ${hidden.has(i.id) ? '' : 'checked'}><span>${i.label}</span></label>`)}
        </div>
      </div>`)}
      <div class="p-form__actions"><button class="p-btn p-btn--filled">Save menu</button></div>
    </form>

    <div class="p-form p-form--wide">
      <h2 class="t-title3" style="margin:0">Text size</h2>
      <div class="p-inline" style="justify-content:space-between">
        <span class="p-field__hint">Makes the ERP 30% bigger — on this computer only (for a big monitor; a notebook keeps the normal size).</span>
        <button type="button" class="p-btn p-btn--tinted" data-erp-size>Larger text</button>
      </div>
    </div>

    <form class="p-form p-form--wide" method="post" action="/admin/settings/close-pos"
          data-ask="Close the POS screen on the café computer?">
      <h2 class="t-title3" style="margin:0">POS screen</h2>
      <div class="p-inline" style="justify-content:space-between">
        <span class="p-field__hint">Closes the full-screen POS on the café computer, so you can use its desktop. The "Passengers POS" icon on the desktop (or restarting the computer) opens it again.</span>
        <button class="p-btn p-btn--tinted">Close POS screen</button>
      </div>
    </form>

    ${backupSection(backup, disk)}

    <section class="p-section">
      <div class="p-inline" style="justify-content:space-between">
        <h2>Recent prints</h2>
        <div class="p-inline">
          <form method="post" action="/admin/settings/retry"><button class="p-btn p-btn--tinted p-btn--sm">Retry failed</button></form>
          <form method="post" action="/admin/settings/test"><button class="p-btn p-btn--tinted p-btn--sm">Print test page</button></form>
        </div>
      </div>
      ${jobs.length === 0
        ? emptyState('Nothing printed yet', 'Bar tickets, receipts and reports will be listed here. In preview mode you can read them here instead of on paper.')
        : html`
      <div class="p-jobs">
        ${jobs.map((j) => html`
        <details class="p-job">
          <summary>
            <span class="t-headline">${j.title}</span>
            <span class="t-footnote t-secondary">${KIND[j.kind]} · ${j.created_at.slice(11, 16)}</span>
            ${j.status === 'printed'
              ? html`<span class="p-badge p-badge--ready">${s.receiptPrinterMode === 'preview' ? 'Preview' : 'Printed'}</span>`
              : j.status === 'pending'
                ? html`<span class="p-badge p-badge--wait">Waiting</span>`
                : html`<span class="p-badge p-badge--danger" title="${j.error ?? ''}">Failed</span>`}
          </summary>
          ${j.error ? html`<p class="t-footnote" style="color:var(--danger);margin:0">${j.error}</p>` : ''}
          ${paper(j.lines, s.paperChars)}
        </details>`)}
      </div>`}
    </section>`,
  });
}
