// ─────────────────────────────────────────────────────────────
// RUNNING LOW: what needs ordering
//   • lowStockAlert(): red box at the bottom of the POS after a sale
//     that took something low (tap OK to hide it)
//   • lowStockConfirm(): list + tick box on "Close shift" — the closer
//     confirms they saw what has to be ordered
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import type { LowItem } from '../logic/stock.ts';

function lowList(items: LowItem[]): SafeHtml {
  return html`
  <ul class="p-low__list">
    ${items.map((i) => html`<li><strong>${i.name}</strong> <span class="num">· ${i.left} left</span>${i.supplier ? html` <span class="p-low__from">· ${i.supplier}</span>` : ''}</li>`)}
  </ul>`;
}

/** Red box at the bottom of the tables screen after a sale */
export function lowStockAlert(items: LowItem[]): SafeHtml | '' {
  if (items.length === 0) return '';
  return html`
  <div class="p-low" role="alert">
    <div>
      <p class="p-low__title">Running low — order more</p>
      ${lowList(items)}
    </div>
    <button type="button" class="p-btn p-btn--sm p-low__ok" data-dismiss-low>OK</button>
  </div>`;
}

/** On "Close shift": the list and a tick box that must be ticked */
export function lowStockConfirm(items: LowItem[]): SafeHtml | '' {
  if (items.length === 0) return '';
  return html`
  <div class="p-low p-low--inline">
    <div>
      <p class="p-low__title">Running low — order more (${items.length})</p>
      ${lowList(items)}
      <label class="p-check" style="min-height:0;justify-content:flex-start">
        <input type="checkbox" name="low_seen" required style="width:22px;height:22px">
        <span class="t-body">I saw the list — it will be ordered</span>
      </label>
    </div>
  </div>`;
}
