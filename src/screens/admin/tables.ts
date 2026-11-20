// ─────────────────────────────────────────────────────────────
// ERP SCREEN: TABLES  (address: /admin/tables)
//   Rename and hide tables, add new ones.
//   Takeaway and Staff can be renamed but not hidden.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, removeButton, type Flash } from './layout.ts';
import type { Table } from '../../logic/types.ts';

const KIND_LABEL: Record<Table['kind'], string> = { dine_in: 'Floor', takeaway: 'Takeaway', staff: 'Staff' };

export function tablesAdminScreen(tables: Table[], flash: Flash | null): SafeHtml {
  return adminPage({
    title: 'Tables',
    section: 'tables',
    subtitle: `${tables.filter((t) => t.active && t.kind === 'dine_in').length} floor tables in use`,
    flash,
    body: html`
    <div class="p-table-wrap">
      <table class="p-table">
        <tbody>
          ${tables.map((t) => html`
          <tr class="${t.active ? '' : 'is-muted'}">
            <td colspan="1">
              <form class="p-inline" method="post" action="/admin/tables/${t.id}">
                <input class="p-input p-input--sm" name="name" value="${t.name}" aria-label="Table name" required style="max-width:240px">
                <span class="p-badge ${t.kind === 'staff' ? 'p-badge--staff' : ''}" style="min-width:80px">${KIND_LABEL[t.kind]}</span>
                ${t.kind === 'dine_in'
                  ? html`<label class="p-inline t-subhead"><input class="p-switch" type="checkbox" name="active" ${t.active ? 'checked' : ''}> Shown</label>`
                  : html`<input type="hidden" name="active" value="on"><span class="t-footnote t-secondary">Always shown</span>`}
                <span class="p-navbar__spacer"></span>
                <button class="p-btn p-btn--tinted p-btn--sm">Save</button>
              </form>
            </td>
            <td class="r">${t.kind === 'dine_in' ? removeButton(`/admin/tables/${t.id}/remove`, t.name) : ''}</td>
          </tr>`)}
        </tbody>
      </table>
    </div>

    <form class="p-inline p-form" method="post" action="/admin/tables" style="max-width:none">
      <input class="p-input" name="name" placeholder="New table name, e.g. Table 11 or Terrace 1" aria-label="New table name" required>
      <button class="p-btn p-btn--filled">Add table</button>
    </form>`,
  });
}
