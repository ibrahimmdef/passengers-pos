// ─────────────────────────────────────────────────────────────
// ERP SCREEN: TABLES  (address: /admin/tables)
//   Rename and hide tables, add new ones.
//   Type: Floor or Takeaway (several takeaway tables are fine, e.g. Wolt). Staff always stays.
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
                ${t.kind === 'staff'
                  ? html`<span class="p-badge p-badge--staff" style="min-width:80px">${KIND_LABEL[t.kind]}</span>
                    <input type="hidden" name="active" value="on"><span class="t-footnote t-secondary">Always shown</span>`
                  : html`${typeSelect(t.kind)}
                    <label class="p-inline t-subhead"><input class="p-switch" type="checkbox" name="active" ${t.active ? 'checked' : ''}> Shown</label>`}
                <span class="p-navbar__spacer"></span>
                <button class="p-btn p-btn--tinted p-btn--sm">Save</button>
              </form>
            </td>
            <td class="r">${t.kind !== 'staff' ? removeButton(`/admin/tables/${t.id}/remove`, t.name) : ''}</td>
          </tr>`)}
        </tbody>
      </table>
    </div>

    <form class="p-inline p-form" method="post" action="/admin/tables" style="max-width:none">
      <input class="p-input" name="name" placeholder="New table name, e.g. Table 11, Terrace 1 or Wolt" aria-label="New table name" required>
      ${typeSelect('dine_in')}
      <button class="p-btn p-btn--filled">Add table</button>
    </form>`,
  });
}

/** Floor or Takeaway (reports split the sales by type) */
function typeSelect(kind: Table['kind']): SafeHtml {
  return html`
  <select class="p-select p-input--sm" name="kind" aria-label="Type" style="max-width:150px">
    <option value="dine_in" ${kind === 'dine_in' ? 'selected' : ''}>Floor</option>
    <option value="takeaway" ${kind === 'takeaway' ? 'selected' : ''}>Takeaway</option>
  </select>`;
}
