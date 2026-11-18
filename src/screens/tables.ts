// ─────────────────────────────────────────────────────────────
// EKRAN: MASALAR  (ünvan: /kassa)
//
// Kassa bu ekranla açılır. Yuxarıda zal masaları,
// sonda Takeaway və Staff. Açıq masada cəm və vaxt görünür.
// 30 saniyədən bir özünü yeniləyir.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import { page, navbar } from './layout.ts';
import { azn, orderNo, since } from '../logic/money.ts';
import type { TableOverview } from '../logic/types.ts';

export function tablesScreen(tables: TableOverview[], toastMessage: string | null): SafeHtml {
  return page({
    title: 'Tables',
    theme: 'dark',
    body: html`
<div class="kassa kassa--tables no-blur">
  ${navbar('Tables')}
  <main class="kassa__scroll">${tablesGrid(tables)}</main>
</div>
${toastMessage ? html`<template id="initial-toast">${toastMessage}</template>` : ''}`,
  });
}

/** Masalar şəbəkəsi. Ayrıca da istifadə olunur: hər 30 saniyədə yalnız bu hissə yenilənir. */
export function tablesGrid(tables: TableOverview[]): SafeHtml {
  const floor = tables.filter((t) => t.kind === 'dine_in');
  const special = tables.filter((t) => t.kind !== 'dine_in');
  return html`
<div id="tables" class="p-tables" hx-get="/kassa/tables-grid" hx-trigger="every 30s" hx-swap="outerHTML">
  <h2 class="p-section-title">Floor</h2>
  <div class="p-tables__row">${floor.map(tableCard)}</div>
  <h2 class="p-section-title">Takeaway &amp; staff</h2>
  <div class="p-tables__row">${special.map(tableCard)}</div>
</div>`;
}

function tableCard(t: TableOverview): SafeHtml {
  const isOpen = t.order_id != null;
  return html`
  <a class="p-table-card p-table-card--${t.kind} ${isOpen ? 'is-open' : ''}" href="/kassa/tables/${t.id}">
    <span class="p-table-card__top">
      <span class="t-title3">${t.name}</span>
      ${isOpen && t.created_at ? html`<span class="t-footnote t-secondary num">${since(t.created_at)}</span>` : ''}
    </span>
    ${t.kind === 'staff' ? html`<span class="t-footnote t-secondary">Not paid · stock only</span>` : ''}
    <span class="p-table-card__foot">
      ${isOpen
        ? html`
          <span class="t-subhead t-secondary num">${orderNo(t.day_no ?? 0)} · ${t.item_count} ${t.item_count === 1 ? 'item' : 'items'}</span>
          <span class="p-table-card__total num">${azn(t.total ?? 0)}</span>`
        : html`<span class="t-subhead t-secondary">Free</span>`}
    </span>
  </a>`;
}
