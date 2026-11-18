// ─────────────────────────────────────────────────────────────
// ERP SCREEN: STOCK  (address: /admin/stock)
//   Counted products and their quantities. Each row has:
//     Receive (goods in) · Waste (spoiled) · Count (stocktake)
//   History of recent moves below.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, emptyState, type Flash } from './layout.ts';
import { orderNo, azn } from '../../logic/money.ts';
import { LOW_STOCK, type StockItem, type StockMove } from '../../logic/stock.ts';

const REASON_LABEL: Record<StockMove['reason'], string> = {
  sale: 'Sale',
  staff: 'Staff use',
  purchase: 'Received',
  waste: 'Waste',
  adjust: 'Count',
};

export function stockScreen(items: StockItem[], history: StockMove[], flash: Flash | null): SafeHtml {
  return adminPage({
    title: 'Counted items',
    section: 'stock',
    subtitle: 'Products counted by the piece, like desserts. Drinks use ingredients instead.',
    flash,
    body: html`
    ${items.length === 0
      ? emptyState('No counted products', 'Turn on “Count in stock” for a product on the Products page.')
      : html`
    <div class="p-table-wrap">
      <table class="p-table">
        <thead><tr><th>Product</th><th class="r">In stock</th><th>Change stock</th></tr></thead>
        <tbody>
          ${items.map((p) => html`
          <tr class="${p.active ? '' : 'is-muted'}">
            <td>
              <span class="t-headline">${p.name}</span>${p.active ? '' : html` <span class="p-badge">Hidden</span>`}
              <div class="t-footnote t-secondary">${p.category} · ${p.unit_cost ? `${azn(p.unit_cost)} per piece` : 'No cost yet'}</div>
            </td>
            <td class="r">
              ${p.stock_qty <= 0
                ? html`<span class="p-badge p-badge--danger">0</span>`
                : p.stock_qty <= LOW_STOCK ? html`<span class="p-badge p-badge--wait">${p.stock_qty}</span>` : p.stock_qty}
            </td>
            <td>
              <form class="p-inline" method="post" action="/admin/stock/${p.id}">
                <select class="p-select p-input--sm" name="action" aria-label="What happened">
                  <option value="receive">Received</option>
                  <option value="waste">Waste</option>
                  <option value="count">Counted</option>
                </select>
                <input class="p-input p-input--sm num" name="qty" inputmode="numeric" placeholder="Qty" aria-label="Quantity" required style="flex:none;width:64px;min-width:0">
                <input class="p-input p-input--sm num p-qty" name="paid" inputmode="decimal" placeholder="Paid ₼" aria-label="Amount paid (only for received)">
                <input class="p-input p-input--sm" name="note" placeholder="Note (optional)" aria-label="Note">
                <button class="p-btn p-btn--tinted p-btn--sm">Save</button>
              </form>
            </td>
          </tr>`)}
        </tbody>
      </table>
    </div>
    <p class="t-footnote t-secondary">Received adds to stock — enter the total you paid in “Paid ₼” to keep the cost up to date. Waste takes away. Counted sets the exact number you counted.</p>`}

    <section class="p-section">
      <h2>History</h2>
      ${history.length === 0
        ? emptyState('No stock changes yet', 'Every sale, staff use and manual change will be listed here.')
        : html`
      <div class="p-table-wrap">
        <table class="p-table">
          <thead><tr><th>When</th><th>Product</th><th>Reason</th><th class="r">Change</th><th>Money · note</th></tr></thead>
          <tbody>
            ${history.map((m) => html`
            <tr>
              <td class="t-secondary num">${m.created_at.slice(5, 16).replace('-', '.')}</td>
              <td>${m.product}</td>
              <td>${REASON_LABEL[m.reason]}${m.order_day_no ? html` <span class="t-secondary num">${orderNo(m.order_day_no)}</span>` : ''}</td>
              <td class="r ${m.qty_delta > 0 ? 'p-delta--plus' : 'p-delta--minus'}">${m.qty_delta > 0 ? `+${m.qty_delta}` : `−${-m.qty_delta}`}</td>
              <td class="t-secondary">${[m.cost ? `${m.reason === 'waste' ? 'Lost' : 'Paid'} ${azn(m.cost)}` : '', m.note ?? ''].filter(Boolean).join(' · ')}</td>
            </tr>`)}
          </tbody>
        </table>
      </div>`}
    </section>`,
  });
}
