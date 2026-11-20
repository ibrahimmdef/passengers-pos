// ─────────────────────────────────────────────────────────────
// ERP SCREEN: TABLES  (address: /admin/tables)
//   • Tables: rename, choose the type (an area or Takeaway), hide, remove, add new ones.
//     Staff always stays.
//   • Below: areas (Floor, Terrace …) — add, rename, remove an empty one. The POS shows
//     each area under its own heading.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, removeButton, type Flash } from './layout.ts';
import type { Table } from '../../logic/types.ts';
import type { TableArea } from '../../logic/tables-admin.ts';

export function tablesAdminScreen(tables: Table[], areas: TableArea[], flash: Flash | null): SafeHtml {
  const dineIn = tables.filter((t) => t.active && t.kind === 'dine_in').length;
  return adminPage({
    title: 'Tables',
    section: 'tables',
    subtitle: `${dineIn} ${dineIn === 1 ? 'table' : 'tables'} in use · ${areas.map((a) => a.name).join(', ')}`,
    flash,
    body: html`
    <section class="p-section">
      <h2>Tables</h2>
      <div class="p-table-wrap">
        <table class="p-table">
          <tbody>
            ${tables.map((t) => html`
            <tr class="${t.active ? '' : 'is-muted'}">
              <td>
                <form class="p-inline" method="post" action="/admin/tables/${t.id}">
                  <input class="p-input p-input--sm" name="name" value="${t.name}" aria-label="Table name" required style="max-width:240px">
                  ${t.kind === 'staff'
                    ? html`<span class="p-badge p-badge--staff" style="min-width:80px">Staff</span>
                      <input type="hidden" name="active" value="on"><span class="t-footnote t-secondary">Always shown</span>`
                    : html`${typeSelect(areas, t)}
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
        <input class="p-input" name="name" placeholder="New table name, e.g. Terrace 1 or Wolt" aria-label="New table name" required>
        ${typeSelect(areas, null)}
        <button class="p-btn p-btn--filled">Add table</button>
      </form>
    </section>

    <section class="p-section">
      <h2>Areas</h2>
      <div class="p-inline" style="flex-wrap:wrap">
        ${areas.map((a) => html`
        <form class="p-inline" method="post" action="/admin/table-areas/${a.id}">
          <input class="p-input p-input--sm" name="name" value="${a.name}" aria-label="Area name" required maxlength="30" style="max-width:160px">
          <span class="t-footnote t-secondary num">${a.tables} ${a.tables === 1 ? 'table' : 'tables'}</span>
          <button class="p-btn p-btn--plain p-btn--sm">Save</button>
        </form>
        ${a.tables === 0 && areas.length > 1 ? html`
        <form method="post" action="/admin/table-areas/${a.id}/remove" data-ask="Remove the area “${a.name}”?">
          <button class="p-btn p-btn--plain p-btn--sm p-btn--danger-text" aria-label="Remove ${a.name}">×</button>
        </form>` : ''}`)}
        <form class="p-inline" method="post" action="/admin/table-areas">
          <input class="p-input p-input--sm" name="name" placeholder="New area, e.g. Terrace" aria-label="New area" required maxlength="30" style="max-width:200px">
          <button class="p-btn p-btn--tinted p-btn--sm">+ Add area</button>
        </form>
      </div>
    </section>`,
  });
}

/** An area (Floor, Terrace …) or Takeaway. New tables start in the first area. */
function typeSelect(areas: TableArea[], t: Table | null): SafeHtml {
  return html`
  <select class="p-select p-input--sm" name="kind" aria-label="Type" style="max-width:170px">
    ${areas.map((a, i) => html`<option value="area-${a.id}" ${(t ? t.kind === 'dine_in' && (t.area_id === a.id || (t.area_id === null && i === 0)) : i === 0) ? 'selected' : ''}>${a.name}</option>`)}
    <option value="takeaway" ${t?.kind === 'takeaway' ? 'selected' : ''}>Takeaway</option>
  </select>`;
}
