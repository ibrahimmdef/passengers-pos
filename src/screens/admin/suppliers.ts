// ─────────────────────────────────────────────────────────────
// ERP SCREENS: SUPPLIERS
//   /admin/suppliers      everyone we buy from and what we owe each of them;
//                         "Add a supplier" with what they bring (tick boxes)
//   /admin/suppliers/:id  one supplier:
//       • New order: only what this supplier brings ("Edit items ›" → /admin/suppliers/:id/items),
//         each row starts with last time's amount and price — tick what came;
//         Not paid (we owe it) / Cash / Bank (paid in full now)
//   /admin/suppliers/:id/new-item  something they bring that isn't in the ERP yet: made and put on their list
//       • Pay what we owe: cash or bank → an expense, we owe less
//       • History (deliveries and payments) and details
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, statCard, emptyState, removeButton, searchBox, searchNone, type Flash } from './layout.ts';
import { azn } from '../../logic/money.ts';
import type { Supplier, SupplierEntry, SupplierItem } from '../../logic/suppliers.ts';
import { deliveryUnit, formatQty, qtyForDelivery, UNITS } from '../../logic/units.ts';
import { paidFromChoice, paidFromText } from './expenses.ts';

/** "We owe 50.00 ₼" (red), "Settled" (green) or "Paid ahead 20.00 ₼" */
function owedBadge(owed: number): SafeHtml {
  if (owed > 0) return html`<span class="p-badge p-badge--danger num">We owe ${azn(owed)}</span>`;
  if (owed < 0) return html`<span class="p-badge p-badge--accent num">Paid ahead ${azn(-owed)}</span>`;
  return html`<span class="p-badge p-badge--ready">Settled</span>`;
}

const shortDate = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '—');

export function suppliersScreen(list: (Supplier & { brings?: string })[], all: SupplierItem[], flash: Flash | null): SafeHtml {
  const owed = list.reduce((sum, s) => sum + Math.max(0, s.owed), 0);
  return adminPage({
    title: 'Suppliers',
    section: 'suppliers',
    subtitle: 'Who we buy from, what they bring and what we still owe them.',
    flash,
    body: html`
    <div class="p-stats">
      ${statCard('We owe in total', azn(owed), `${list.filter((s) => s.owed > 0).length} of ${list.length} suppliers`)}
    </div>

    ${list.length === 0
      ? emptyState('No suppliers yet', 'Add the people and companies you buy from (milk, coffee beans, cups …).')
      : html`
    <div class="p-table-wrap">
      <table class="p-table p-table--compact">
        <thead><tr><th>Supplier</th><th>Brings</th><th>Last</th><th class="r">Balance</th><th></th></tr></thead>
        <tbody>
          ${list.map((s) => html`
          <tr class="${s.active ? '' : 'is-muted'}">
            <td><a class="t-headline p-link" href="/admin/suppliers/${s.id}">${s.name}</a>${s.phone ? html`<div class="t-footnote t-secondary num">${s.phone}</div>` : ''}</td>
            <td class="t-secondary">${s.brings || '—'}</td>
            <td class="num t-secondary p-nowrap">${shortDate(s.last_date)}</td>
            <td class="r">${owedBadge(s.owed)}</td>
            <td class="r"><a class="p-btn p-btn--tinted p-btn--sm" href="/admin/suppliers/${s.id}">Open ›</a></td>
          </tr>`)}
        </tbody>
      </table>
    </div>`}

    <section class="p-section">
      <h2>Add a supplier</h2>
      <form class="p-form" method="post" action="/admin/suppliers" style="max-width:760px">
        <div class="p-inline">
          <input class="p-input" name="name" placeholder="Name, e.g. Milk farm" aria-label="Name" required>
          <input class="p-input num" name="phone" placeholder="Phone (optional)" aria-label="Phone" style="flex:none;width:180px">
          <input class="p-input" name="note" placeholder="Note (optional)" aria-label="Note">
        </div>
        <div class="p-inline" style="justify-content:space-between">
          <span class="t-subhead">What do they bring?</span>
          ${searchBox('Search items', all.length)}
        </div>
        ${itemChoices(all, new Set())}
        <div class="p-form__actions"><button class="p-btn p-btn--filled">Add supplier</button></div>
      </form>
    </section>`,
  });
}

interface SupplierPage {
  supplier: Supplier;
  /** What they bring */
  items: SupplierItem[];
  history: SupplierEntry[];
  today: string;
  /** How the last order was paid ('' = not paid) */
  lastPaid: string;
}

export function supplierScreen({ supplier: s, items, history, today, lastPaid }: SupplierPage, flash: Flash | null): SafeHtml {
  return adminPage({
    title: s.name,
    section: 'suppliers',
    subtitle: [s.phone, s.note].filter(Boolean).join(' · ') || 'Deliveries and payments.',
    actions: html`<a class="p-btn p-btn--plain" href="/admin/suppliers">‹ All suppliers</a>`,
    flash,
    body: html`
    <div class="p-stats">
      <div class="p-stat">
        <span class="t-footnote t-secondary">Balance</span>
        <span class="p-stat__value num ${s.owed > 0 ? 'p-delta--minus' : ''}">${azn(Math.abs(s.owed))}</span>
        <span>${owedBadge(s.owed)}</span>
      </div>
    </div>

    <section class="p-section">
      <div class="p-inline" style="justify-content:space-between">
        <h2>New order</h2>
        <div class="p-tools">
          ${searchBox('Search their items', items.length)}
          <a class="p-btn p-btn--plain" href="/admin/suppliers/${s.id}/items">Edit items</a>
          <a class="p-btn p-btn--tinted" href="/admin/suppliers/${s.id}/new-item">New item</a>
        </div>
      </div>
      ${deliveryForm(s, items, today, lastPaid)}
      ${searchNone}
    </section>

    <section class="p-section">
      <h2>Pay what we owe</h2>
      <form class="p-form" method="post" action="/admin/suppliers/${s.id}/pay" style="max-width:720px">
        <div class="p-form__row">
          <div class="p-field"><label for="p-amount">Amount (₼)</label><input class="p-input num" id="p-amount" name="amount" inputmode="decimal" placeholder="${s.owed > 0 ? (s.owed / 100).toFixed(2) : '0.00'}" required></div>
          <div class="p-field"><label for="p-date">Date</label><input class="p-input num" id="p-date" name="date" type="date" value="${today}" max="${today}" required></div>
        </div>
        <div class="p-form__row">
          <div class="p-field"><span>Paid</span>${paidFromChoice()}</div>
          <div class="p-field"><label for="p-note">Note</label><input class="p-input" id="p-note" name="note" placeholder="optional" maxlength="160"></div>
        </div>
        <span class="p-field__hint">Money only: stock does not change here. When goods come, use “New order” above.</span>
        <div class="p-form__actions"><button class="p-btn p-btn--filled">Record payment</button></div>
      </form>
    </section>

    <section class="p-section">
      <h2>History</h2>
      ${history.length === 0
        ? emptyState('Nothing yet', 'Deliveries and payments will be listed here.')
        : html`
      <div class="p-table-wrap">
        <table class="p-table p-table--compact">
          <thead><tr><th>Date</th><th>What</th><th>Details</th><th class="r">Amount</th><th></th></tr></thead>
          <tbody>
            ${history.map((h) => html`
            <tr>
              <td class="num p-nowrap">${shortDate(h.date)}</td>
              <td class="p-nowrap">${h.kind === 'goods'
                ? html`<span class="p-badge p-badge--wait">Delivery</span>`
                : html`<span class="p-badge p-badge--ready">Paid</span> <span class="t-footnote t-secondary">${paidFromText(h)}</span>`}</td>
              <td>${h.note}<div class="t-footnote t-secondary">by ${h.by ?? '—'}</div></td>
              <td class="r num t-headline p-nowrap">${h.amount === 0 ? html`<span class="t-secondary">No price</span>` : `${h.kind === 'goods' ? '+' : '−'}${azn(h.amount)}`}</td>
              <td class="r">
                <form method="post" action="${h.kind === 'goods' ? `/admin/suppliers/delivery/${h.id}/remove` : `/admin/expenses/${h.id}/remove`}"
                  data-ask="${h.kind === 'goods' ? 'Delete this delivery? What it added to stock is taken back out.' : 'Delete this payment? Use it only for a mistake.'}">
                  <button class="p-btn p-btn--plain p-btn--sm p-btn--danger-text">Delete</button>
                </form>
              </td>
            </tr>`)}
          </tbody>
        </table>
      </div>`}
    </section>

    <section class="p-section">
      <h2>Details</h2>
      <form class="p-form" method="post" action="/admin/suppliers/${s.id}">
        <div class="p-form__row">
          <div class="p-field"><label for="name">Name</label><input class="p-input" id="name" name="name" value="${s.name}" required></div>
          <div class="p-field"><label for="phone">Phone</label><input class="p-input num" id="phone" name="phone" value="${s.phone}"></div>
        </div>
        <div class="p-field"><label for="note">Note</label><input class="p-input" id="note" name="note" value="${s.note}"></div>
        <label class="p-check">
          <span><span class="t-body">Active</span><br><span class="p-field__hint">Turn off when you stop buying from them. History stays.</span></span>
          <input class="p-switch" type="checkbox" name="active" ${s.active ? 'checked' : ''}>
        </label>
        <div class="p-form__actions"><button class="p-btn p-btn--tinted">Save details</button></div>
      </form>
      ${removeButton(`/admin/suppliers/${s.id}/remove`, s.name)}
    </section>`,
  });
}

/**
 * Order form: what they bring, each row starting with last time's amount and price.
 * Tick what came (typing ticks it too), change what is different, choose how it was paid.
 */
function deliveryForm(s: Supplier, items: SupplierItem[], today: string, lastPaid: string): SafeHtml {
  const only = items.length === 1;
  return html`
  <form class="p-form" method="post" action="/admin/suppliers/${s.id}/delivery" style="max-width:760px" data-order>
    ${items.length === 0
      ? html`<p class="p-note">Choose what ${s.name} brings: <a class="p-link" href="/admin/suppliers/${s.id}/items">Edit items ›</a> — then you only tick what came.</p>`
      : html`
    <div class="p-table-wrap">
      <table class="p-table p-table--compact">
        <thead><tr><th>Came</th><th class="r">In stock</th><th>Amount</th><th>Price (₼, total)</th></tr></thead>
        <tbody>
          ${items.map((i) => {
            const key = `${i.kind}_${i.id}`;
            return html`
          <tr data-find="${i.name}">
            <td><label class="p-inline" style="flex-wrap:nowrap;cursor:pointer">
              <input type="checkbox" name="take_${key}" ${only ? 'checked' : ''} style="width:20px;height:20px">
              <span class="t-headline">${i.name}</span></label></td>
            <td class="r t-secondary p-nowrap">${formatQty(i.stock_qty, i.unit)}</td>
            <td><div class="p-inline" style="flex-wrap:nowrap"><input class="p-input p-input--sm num p-qty" name="qty_${key}" value="${i.last_qty ? qtyForDelivery(i.last_qty, i.unit) : ''}" inputmode="decimal" placeholder="0" aria-label="${i.name} quantity in ${deliveryUnit(i.unit)}"><span class="t-secondary">${deliveryUnit(i.unit)}</span></div></td>
            <td><input class="p-input p-input--sm num p-qty" name="price_${key}" value="${i.last_price ? (i.last_price / 100).toFixed(2) : ''}" inputmode="decimal" placeholder="0.00" aria-label="${i.name} price"></td>
          </tr>`;
          })}
        </tbody>
      </table>
    </div>`}
    <div class="p-field"><span>Paid</span>${paidFromChoice('paid_from', true, lastPaid)}</div>
    <details>
      <summary class="t-subhead p-link" style="cursor:pointer">Other goods, date, note</summary>
      <div class="p-form__row" style="margin-top:var(--s3)">
        <div class="p-field"><label for="d-other">Other goods, not in stock (₼)</label><input class="p-input num" id="d-other" name="other" inputmode="decimal" placeholder="optional"></div>
        <div class="p-field"><label for="d-date">Date</label><input class="p-input num" id="d-date" name="date" type="date" value="${today}" max="${today}" required></div>
      </div>
      <div class="p-field" style="margin-top:var(--s3)"><label for="d-note">Note</label><input class="p-input" id="d-note" name="note" placeholder="optional, e.g. invoice no." maxlength="160"></div>
    </details>
    <span class="p-field__hint">Amounts and prices start with last time’s. Stock goes up and the average cost updates. No price (free, or not known yet)? Leave it empty: stock still goes up and we owe nothing. “Not paid” adds it to what we owe; Cash / Bank pays the whole order now.</span>
    <div class="p-form__actions"><button class="p-btn p-btn--filled">Receive order</button></div>
  </form>`;
}

/** Tick boxes for every ingredient and counted item: what a supplier brings */
function itemChoices(all: SupplierItem[], chosen: Set<string>): SafeHtml {
  const group = (title: string, list: SupplierItem[]) => list.length === 0 ? '' : html`
    <div class="p-field" data-find-group>
      <span>${title}</span>
      <div class="p-choices">
        ${list.map((i) => html`
        <label class="p-choice" data-find="${i.name}"><input type="checkbox" name="items" value="${i.kind}:${i.id}" ${chosen.has(`${i.kind}:${i.id}`) ? 'checked' : ''}><span>${i.name}</span></label>`)}
      </div>
    </div>`;
  if (all.length === 0) return html`<p class="p-field__hint">No ingredients yet — add them on <a class="p-link" href="/admin/ingredients">Ingredients</a>.</p>`;
  return html`
    ${group('Ingredients', all.filter((i) => i.kind === 'ingredient'))}
    ${group('Counted items', all.filter((i) => i.kind === 'product'))}
    ${searchNone}`;
}

/** ERP → Suppliers → a supplier → Edit items: what they bring (shown in their order form). */
export function supplierItemsScreen(s: Supplier, all: SupplierItem[], items: SupplierItem[], flash: Flash | null): SafeHtml {
  return adminPage({
    title: `${s.name} brings`,
    section: 'suppliers',
    subtitle: 'Tick what this supplier brings. Only these show in their order form.',
    actions: html`<div class="p-tools">${searchBox('Search items', all.length)}<a class="p-btn p-btn--plain" href="/admin/suppliers/${s.id}">‹ ${s.name}</a></div>`,
    flash,
    body: html`
    <form class="p-form" method="post" action="/admin/suppliers/${s.id}/items" style="max-width:760px">
      ${itemChoices(all, new Set(items.map((i) => `${i.kind}:${i.id}`)))}
      <span class="p-field__hint">Something new? <a class="p-link" href="/admin/suppliers/${s.id}/new-item">Add a new item</a></span>
      <div class="p-form__actions">
        <a class="p-btn p-btn--plain" href="/admin/suppliers/${s.id}">Cancel</a>
        <button class="p-btn p-btn--filled">Save</button>
      </div>
    </form>`,
  });
}

/** ERP → Suppliers → a supplier → New item: makes an ingredient and puts it on this supplier's list. */
export function supplierNewItemScreen(s: Supplier, flash: Flash | null): SafeHtml {
  return adminPage({
    title: 'New item',
    section: 'suppliers',
    subtitle: `Something ${s.name} brings that isn’t in the ERP yet. It shows in their order form right away.`,
    actions: html`<a class="p-btn p-btn--plain" href="/admin/suppliers/${s.id}">‹ ${s.name}</a>`,
    flash,
    body: html`
    <form class="p-form" method="post" action="/admin/suppliers/${s.id}/new-item">
      <div class="p-field">
        <label for="name">Name</label>
        <input class="p-input" id="name" name="name" placeholder="Oat milk" required>
      </div>
      <div class="p-form__row">
        <div class="p-field">
          <label for="unit">Unit</label>
          <select class="p-select" id="unit" name="unit">${UNITS.map((u) => html`<option value="${u.id}">${u.label}</option>`)}</select>
        </div>
        <div class="p-field">
          <label for="low_level">Show “Low” at</label>
          <input class="p-input num" id="low_level" name="low_level" inputmode="numeric" placeholder="optional, e.g. 1000">
        </div>
      </div>
      <span class="p-field__hint">Sold by the piece, like water or a dessert? <a class="p-link" href="/admin/stock/new?supplier=${s.id}">Add it as a counted item ›</a></span>
      <div class="p-form__actions">
        <a class="p-btn p-btn--plain" href="/admin/suppliers/${s.id}">Cancel</a>
        <button class="p-btn p-btn--filled">Add item</button>
      </div>
    </form>`,
  });
}
