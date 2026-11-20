// ─────────────────────────────────────────────────────────────
// ERP SCREEN: CHANGE LOG   /admin/log?date=2026-11-20&user=3
//   Who changed what in the ERP (and cancels / cash outs on the POS), newest first.
//   Edits show what changed: "price: 5.80 ₼ → 6.00 ₼".
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, emptyState } from './layout.ts';
import type { ChangeLine } from '../../logic/audit.ts';

interface LogData {
  lines: ChangeLine[];
  people: { id: number; name: string }[];
  date: string;
  userId: number | null;
  today: string;
}

export function logScreen({ lines, people, date, userId, today }: LogData): SafeHtml {
  return adminPage({
    title: 'Change log',
    section: 'log',
    subtitle: 'Who changed what, and when. Newest first.',
    body: html`
    <form class="p-inline" method="get" action="/admin/log" style="flex-wrap:wrap">
      <input class="p-input num" type="date" name="date" value="${date}" max="${today}" aria-label="Day" style="width:auto">
      <select class="p-select" name="user" aria-label="Person" style="max-width:200px">
        <option value="">Everyone</option>
        ${people.map((p) => html`<option value="${p.id}" ${p.id === userId ? 'selected' : ''}>${p.name}</option>`)}
      </select>
      <button class="p-btn p-btn--tinted">Show</button>
      ${date || userId ? html`<a class="p-btn p-btn--plain" href="/admin/log">All</a>` : ''}
    </form>

    ${lines.length === 0 ? emptyState('Nothing here', 'Changes in the ERP will be written here.') : html`
    <div class="p-table-wrap">
      <table class="p-table p-table--compact">
        <thead><tr><th>When</th><th>Who</th><th>Page</th><th>What</th><th>Details</th></tr></thead>
        <tbody>
          ${lines.map((l) => html`
          <tr>
            <td class="num p-nowrap t-secondary">${l.at.slice(0, 16)}</td>
            <td class="p-nowrap">${l.user_name ?? '—'}</td>
            <td class="p-nowrap"><span class="p-badge">${l.area}</span></td>
            <td class="t-headline">${l.action}</td>
            <td class="t-footnote t-secondary">${l.detail || '—'}</td>
          </tr>`)}
        </tbody>
      </table>
    </div>
    <p class="t-footnote t-secondary">The last ${lines.length} changes are shown. PINs are never written here.</p>`}`,
  });
}
