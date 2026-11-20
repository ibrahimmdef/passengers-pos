// ─────────────────────────────────────────────────────────────
// SCREEN: TABLES  (address: /pos)
//
// The POS opens on this screen. Dine-in tables by area (Floor, Terrace …),
// then Takeaway and Staff. Open tables show their total and time.
// Refreshes itself every 30 seconds.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import { page, navbar, type PosContext, type Flash } from './layout.ts';
import { azn, orderNo, since } from '../logic/money.ts';
import type { TableOverview } from '../logic/types.ts';
import { lowStockAlert } from './low-stock.ts';
import type { LowItem } from '../logic/stock.ts';

/** low: what the last sale took that is now running low (red box at the bottom) */
export function tablesScreen(tables: TableOverview[], ctx: PosContext, flash: Flash | null, low: LowItem[] = []): SafeHtml {
  return page({
    title: 'Tables',
    theme: 'dark',
    flash,
    idleLock: true,
    body: html`
<div class="pos pos--tables no-blur">
  ${navbar('Tables', ctx)}
  <main class="pos__scroll">${tablesGrid(tables)}</main>
</div>
${lowStockAlert(low)}`,
  });
}

/** The table grid. Also served on its own: only this part refreshes every 30 seconds. */
export function tablesGrid(tables: TableOverview[]): SafeHtml {
  // dine-in tables by area (Floor, Terrace …), in the order of the areas
  const areas = new Map<string, TableOverview[]>();
  for (const t of tables.filter((t) => t.kind === 'dine_in')) {
    const name = t.area_name ?? 'Floor';
    areas.set(name, [...(areas.get(name) ?? []), t]);
  }
  const special = tables.filter((t) => t.kind !== 'dine_in');
  return html`
<div id="tables" class="p-tables" hx-get="/pos/tables-grid" hx-trigger="every 30s" hx-swap="outerHTML">
  ${[...areas].map(([name, list]) => html`
  <h2 class="p-section-title">${name}</h2>
  <div class="p-tables__row">${list.map(tableCard)}</div>`)}
  <h2 class="p-section-title">Takeaway &amp; staff</h2>
  <div class="p-tables__row">${special.map(tableCard)}</div>
</div>`;
}

function tableCard(t: TableOverview): SafeHtml {
  const isOpen = t.order_id != null;
  return html`
  <a class="p-table-card p-table-card--${t.kind} ${isOpen ? 'is-open' : ''}" href="/pos/tables/${t.id}">
    <span class="p-table-card__top">
      <span class="t-title3">${t.name}</span>
      ${isOpen && t.created_at ? html`<span class="t-footnote t-secondary num">${since(t.created_at)}</span>` : ''}
    </span>
    ${t.kind === 'staff' ? html`<span class="t-footnote t-secondary">Not paid · stock only</span>` : ''}
    <span class="p-table-card__foot">
      ${isOpen
        ? html`
          <span class="t-subhead t-secondary num">${orderNo(t.day_no ?? 0)} · ${t.item_count} ${t.item_count === 1 ? 'item' : 'items'}${t.owner ? ` · ${t.owner}` : ''}</span>
          <span class="p-table-card__total num">${azn(t.total ?? 0)}</span>`
        : html`<span class="t-subhead t-secondary">Free</span>`}
    </span>
  </a>`;
}
