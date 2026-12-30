// ─────────────────────────────────────────────────────────────
// ERP SCREEN: INGREDIENTS  (address: /admin/ingredients)
//   Beans, milk, cups ... with their stock in g / ml / pcs.
//   Each row: Counted · Waste (deliveries come in via Suppliers). New ingredient form, history below.
//   Edit form: /admin/ingredients/:id
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, emptyState, removeButton, searchBox, searchNone, type Flash } from './layout.ts';
import { orderNo } from '../../logic/money.ts';
import { formatQty, UNITS, costUnitLabel, costForDisplay } from '../../logic/units.ts';
import { azn } from '../../logic/money.ts';
import type { Ingredient, IngredientWithUse, IngredientMove } from '../../logic/ingredients.ts';

const REASON_LABEL: Record<IngredientMove['reason'], string> = {
  sale: 'Sale', staff: 'Staff use', purchase: 'Received', waste: 'Waste', adjust: 'Count',
};

/** "Paid", "Lost" (waste, or counted less than in stock) or "Extra" (counted more) — the money value of a move */
export function moveValueLabel(m: { reason: string; qty_delta: number }): string {
  if (m.reason === 'purchase') return 'Paid';
  if (m.reason === 'adjust' && m.qty_delta > 0) return 'Extra';
  return 'Lost';
}

/** Red when below 0, orange at or below the low level, plain otherwise. */
export function stockBadge(i: Ingredient): SafeHtml {
  const text = formatQty(i.stock_qty, i.unit);
  if (i.stock_qty < 0) return html`<span class="p-badge p-badge--danger" title="Below zero — count it">${text}</span>`;
  if (i.stock_qty <= i.low_level) return html`<span class="p-badge p-badge--wait">${text}</span>`;
  return html`${text}`;
}

/** "31.40 ₼ per kg" or "No cost yet" */
export function costText(i: Ingredient): string {
  return i.cost_per_1000 ? `${azn(costForDisplay(i.cost_per_1000, i.unit))} ${costUnitLabel(i.unit)}` : 'No cost yet';
}

/** "In 11 recipes · low at 1 kg · 31.40 ₼ per kg" */
function usageNote(i: IngredientWithUse, from: string[] | undefined): string {
  const used = i.used_in ? `In ${i.used_in} ${i.used_in === 1 ? 'recipe' : 'recipes'}` : 'Not in any recipe';
  const low = i.low_level ? ` · low at ${formatQty(i.low_level, i.unit)}` : '';
  return `${used}${low} · ${costText(i)} · ${from?.length ? `from ${from.join(', ')}` : 'no supplier'}`;
}

interface SupplierOption {
  id: number;
  name: string;
}

export function ingredientsScreen(
  items: IngredientWithUse[], history: IngredientMove[], stockValue: number, suppliers: SupplierOption[], fromSuppliers: Map<number, string[]>, flash: Flash | null,
): SafeHtml {
  const needsCount = items.filter((i) => i.active && i.stock_qty < 0).length;

  return adminPage({
    title: 'Ingredients',
    section: 'ingredients',
    subtitle: 'Used by recipes. Every sale and staff use takes them from stock automatically.',
    actions: searchBox('Search ingredients or suppliers', items.length),
    flash,
    body: html`
    ${needsCount ? html`
    <p class="p-alert">${needsCount} ${needsCount === 1 ? 'ingredient is' : 'ingredients are'} below zero. Count ${needsCount === 1 ? 'it' : 'them'} and use “Counted” to fix the number.</p>` : ''}

    ${stockValue ? html`
    <ul class="p-list">
      <li class="p-row">
        <div class="p-row__main"><span class="t-headline">Goods in stock now</span><span class="t-footnote t-secondary">Ingredients and counted items, at average cost</span></div>
        <span class="p-row__end num">${azn(stockValue)}</span>
      </li>
    </ul>` : ''}

    ${items.length === 0
      ? emptyState('No ingredients yet', 'Add coffee beans, milk, cups and so on below. Then add them to recipes on the Products page.')
      : html`
    <div class="p-table-wrap" data-find-group>
      <table class="p-table">
        <thead><tr><th>Ingredient</th><th class="r">In stock</th><th>Change stock</th></tr></thead>
        <tbody>
          ${items.map((i) => html`
          <tr class="${i.active ? '' : 'is-muted'}" data-find="${i.name} ${(fromSuppliers.get(i.id) ?? []).join(' ')}">
            <td>
              <a class="t-headline p-link" href="/admin/ingredients/${i.id}">${i.name}</a>${i.active ? '' : html` <span class="p-badge">Hidden</span>`}
              <div class="t-footnote t-secondary">${usageNote(i, fromSuppliers.get(i.id))}</div>
            </td>
            <td class="r p-nowrap">${stockBadge(i)}</td>
            <td>
              <form class="p-inline" method="post" action="/admin/ingredients/${i.id}/stock">
                <select class="p-select p-input--sm" name="action" aria-label="What happened">
                  <option value="count">Counted</option>
                  <option value="waste">Waste</option>
                </select>
                <input class="p-input p-input--sm num p-qty" name="qty" inputmode="numeric" placeholder="${i.unit}" aria-label="Quantity in ${i.unit}" required>
                <input class="p-input p-input--sm" name="note" placeholder="Note" aria-label="Note">
                <button class="p-btn p-btn--tinted p-btn--sm">Save</button>
              </form>
            </td>
          </tr>`)}
        </tbody>
      </table>
    </div>
    ${searchNone}
    <p class="t-footnote t-secondary">Quantities are in the ingredient’s unit: grams, millilitres or pieces (1 kg = 1000 g, 1 L = 1000 ml).
      Counted sets the exact amount you counted; the difference is shown in money (Lost / Extra). Waste takes away what spoiled.
      Goods that arrive are entered on <a class="p-link" href="/admin/suppliers">Suppliers</a> → the supplier → Delivery.</p>`}

    <section class="p-section">
      <h2>New ingredient</h2>
      <form class="p-form p-inline" method="post" action="/admin/ingredients" style="max-width:none">
        <input class="p-input" name="name" placeholder="Name, e.g. Coffee beans" aria-label="Ingredient name" required>
        <select class="p-select" name="unit" aria-label="Unit" style="flex:none;width:180px">
          ${UNITS.map((u) => html`<option value="${u.id}">${u.label}</option>`)}
        </select>
        <input class="p-input num" name="low_level" inputmode="numeric" placeholder="Low at (optional)" aria-label="Low level" style="flex:none;width:170px">
        <select class="p-select" name="supplier_id" aria-label="Supplier" style="flex:none;width:200px">
          <option value="">Supplier (optional)</option>
          ${suppliers.map((s) => html`<option value="${s.id}">${s.name}</option>`)}
        </select>
        <button class="p-btn p-btn--filled">Add ingredient</button>
      </form>
    </section>

    <section class="p-section">
      <h2>History</h2>
      ${history.length === 0
        ? emptyState('No ingredient changes yet', 'Every sale, staff use and manual change will be listed here.')
        : html`
      <div class="p-table-wrap">
        <table class="p-table">
          <thead><tr><th>When</th><th>Ingredient</th><th>Reason</th><th class="r">Change</th><th>Money · note</th></tr></thead>
          <tbody>
            ${history.map((m) => html`
            <tr>
              <td class="t-secondary num">${m.created_at.slice(5, 16).replace('-', '.')}</td>
              <td>${m.ingredient}</td>
              <td>${REASON_LABEL[m.reason]}${m.order_day_no ? html` <span class="t-secondary num">${orderNo(m.order_day_no)}</span>` : ''}</td>
              <td class="r ${m.qty_delta > 0 ? 'p-delta--plus' : 'p-delta--minus'}">${m.qty_delta > 0 ? '+' : ''}${formatQty(m.qty_delta, m.unit)}</td>
              <td class="t-secondary">${[m.cost ? `${moveValueLabel(m)} ${azn(m.cost)}` : '', m.note ?? ''].filter(Boolean).join(' · ')}</td>
            </tr>`)}
          </tbody>
        </table>
      </div>`}
    </section>`,
  });
}

/** Edit an ingredient: name, low level, shown/hidden. The unit can't change (stock is stored in it). */
export function ingredientFormScreen(i: Ingredient, suppliers: SupplierOption[], chosen: number[], flash: Flash | null): SafeHtml {
  return adminPage({
    title: i.name,
    section: 'ingredients',
    subtitle: `In stock: ${formatQty(i.stock_qty, i.unit)} · ${costText(i)}. Unit: ${i.unit} (can’t be changed).`,
    actions: html`<a class="p-btn p-btn--plain" href="/admin/ingredients">‹ All ingredients</a>`,
    flash,
    body: html`
    <form class="p-form" method="post" action="/admin/ingredients/${i.id}">
      <div class="p-field">
        <label for="name">Name</label>
        <input class="p-input" id="name" name="name" value="${i.name}" required>
      </div>
      <div class="p-field">
        <label for="cost">Purchase cost (₼ ${costUnitLabel(i.unit)})</label>
        <input class="p-input num" id="cost" name="cost" value="${i.cost_per_1000 ? (costForDisplay(i.cost_per_1000, i.unit) / 100).toFixed(2) : ''}" inputmode="decimal" placeholder="e.g. 32.00">
        <span class="p-field__hint">Updates by itself when a delivery with a price arrives (Suppliers). Change it here only to correct it.</span>
      </div>
      <div class="p-field">
        <span>Who brings it</span>
        ${suppliers.length === 0
          ? html`<span class="p-field__hint">No suppliers yet — add them on the <a class="p-link" href="/admin/suppliers">Suppliers</a> page.</span>`
          : html`
        <div class="p-choices">
          ${suppliers.map((s) => html`
          <label class="p-choice"><input type="checkbox" name="supplier_ids" value="${s.id}" ${chosen.includes(s.id) ? 'checked' : ''}><span>${s.name}</span></label>`)}
        </div>
        <span class="p-field__hint">The supplier’s delivery form will offer this ingredient.</span>`}
      </div>
      <div class="p-field">
        <label for="low_level">Show “Low” at (${i.unit})</label>
        <input class="p-input num" id="low_level" name="low_level" value="${i.low_level}" inputmode="numeric">
        <span class="p-field__hint">When stock drops to this number, it shows on the Dashboard.</span>
      </div>
      <label class="p-check">
        <span><span class="t-body">In use</span><br><span class="p-field__hint">Turn off for ingredients you no longer buy.</span></span>
        <input class="p-switch" type="checkbox" name="active" ${i.active ? 'checked' : ''}>
      </label>
      <div class="p-form__actions">
        <a class="p-btn p-btn--plain" href="/admin/ingredients">Cancel</a>
        <button class="p-btn p-btn--filled">Save changes</button>
      </div>
    </form>
    ${removeButton(`/admin/ingredients/${i.id}/remove`, i.name)}`,
  });
}
