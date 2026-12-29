// ─────────────────────────────────────────────────────────────
// ERP SCREEN: PRODUCTS  (address: /admin/products)
//   Product list by category, a "New product" button,
//   and adding / renaming categories at the bottom.
//   Product form: /admin/products/new and /admin/products/12
// ─────────────────────────────────────────────────────────────
import { MAX_CHOICES, type Choice } from '../../logic/choices.ts';
import { html, type SafeHtml } from '../html.ts';
import { adminPage, emptyState, removeButton, searchBox, searchNone, type Flash } from './layout.ts';
import { azn } from '../../logic/money.ts';
import type { ProductRow } from '../../logic/catalog.ts';
import type { Category, Product } from '../../logic/types.ts';
import type { Ingredient, RecipeLine } from '../../logic/ingredients.ts';
import { formatQty } from '../../logic/units.ts';
import { marginPercent, type ProductCost } from '../../logic/costs.ts';

export function productsScreen(
  categories: Category[], products: ProductRow[], recipeCounts: Map<number, number>,
  costs: Map<number, ProductCost>, flash: Flash | null,
): SafeHtml {
  return adminPage({
    title: 'Products',
    section: 'products',
    subtitle: `${products.filter((p) => p.active).length} on the menu · ${products.filter((p) => !p.active).length} hidden`,
    actions: html`<div class="p-tools">${searchBox('Search products', products.length)}<a class="p-btn p-btn--filled" href="/admin/products/new">New product</a></div>`,
    flash,
    body: html`
    ${categories.map((c) => {
      const items = products.filter((p) => p.category_id === c.id);
      if (!c.active && items.length === 0) return '';
      return html`
    <section class="p-section" data-find-group>
      <h2>${c.name}${c.active ? '' : html` <span class="p-badge">Hidden</span>`}</h2>
      ${items.length === 0 ? emptyState('No products', `Add one with “New product” and choose ${c.name}.`) : html`
      <div class="p-table-wrap">
        <table class="p-table">
          <thead><tr><th>Name</th><th>Code</th><th class="r">Price</th><th class="r">Cost · margin</th><th>Stock / recipe</th><th>Status</th><th></th></tr></thead>
          <tbody>
            ${items.map((p) => html`
            <tr class="${p.active ? '' : 'is-muted'}" data-find="${p.name} ${p.sku ?? ''} ${c.name}">
              <td class="t-headline">${p.name}</td>
              <td class="t-secondary num">${p.sku ?? '—'}</td>
              <td class="r">${azn(p.price)}</td>
              <td class="r p-nowrap">${costCell(p, costs.get(p.id))}</td>
              <td class="num">${stockCell(p, recipeCounts.get(p.id) ?? 0)}</td>
              <td>${p.active ? html`<span class="p-badge p-badge--ready">On menu</span>` : html`<span class="p-badge">Hidden</span>`}</td>
              <td class="r"><a class="p-btn p-btn--plain p-btn--sm" href="/admin/products/${p.id}">Edit</a></td>
            </tr>`)}
          </tbody>
        </table>
      </div>`}
    </section>`;
    })}
    ${searchNone}

    <section class="p-section">
      <h2>Categories</h2>
      <div class="p-form">
        ${categories.map((c) => html`
        <div class="p-inline ${c.active ? '' : 'is-muted'}">
          <form class="p-inline" method="post" action="/admin/categories/${c.id}">
            <input class="p-input p-input--sm" name="name" value="${c.name}" aria-label="Category name" required>
            <button class="p-btn p-btn--tinted p-btn--sm">${c.active ? 'Rename' : 'Rename · show again'}</button>
          </form>
          ${c.active ? removeButton(`/admin/categories/${c.id}/remove`, `the category ${c.name}`) : html`<span class="p-badge">Hidden</span>`}
        </div>`)}
        <form class="p-inline" method="post" action="/admin/categories">
          <input class="p-input p-input--sm" name="name" placeholder="New category, e.g. Breakfast" aria-label="New category name" required>
          <button class="p-btn p-btn--filled p-btn--sm">Add category</button>
        </form>
      </div>
    </section>`,
  });
}

/** What the "Stock / recipe" column shows for a product. */
function stockCell(p: ProductRow, recipeLines: number): SafeHtml {
  if (p.track_stock) return html`${p.stock_qty} left`;
  if (recipeLines) return html`<span class="t-secondary">Recipe · ${recipeLines} ${recipeLines === 1 ? 'ingredient' : 'ingredients'}</span>`;
  return html`<span class="p-badge p-badge--wait">No recipe</span>`;
}

/** "0.92 ₼ · 84%" — orange when some ingredient has no cost yet. */
function costCell(p: Product, cost: ProductCost | undefined): SafeHtml {
  if (!cost || cost.total === 0) return html`<span class="t-secondary">—</span>`;
  const margin = marginPercent(p.price, cost.total);
  const text = `${azn(cost.total)} · ${margin ?? '—'}%`;
  return cost.incomplete ? html`<span class="p-badge p-badge--wait" title="Some ingredients have no cost yet">${text}</span>` : html`${text}`;
}

interface RecipeData {
  lines: RecipeLine[];
  /** Ingredients that can still be added (active, not yet in the recipe) */
  available: Ingredient[];
  cost: ProductCost;
  /** Syrups the guest can choose from (Lemonade), ticked or not */
  options: (Choice & { on: boolean })[];
}

/** New product or edit form. On edit, the recipe is shown below the form. */
export function productFormScreen(
  categories: Category[], nextCodes: Record<number, string>, product: Product | null, recipe: RecipeData | null, flash: Flash | null,
): SafeHtml {
  const isNew = product === null;
  const price = product ? (product.price / 100).toFixed(2) : '';

  return adminPage({
    title: isNew ? 'New product' : product.name,
    section: 'products',
    subtitle: isNew ? 'Add a product to the menu.' : 'Changes apply to new orders. Old receipts keep their prices.',
    actions: html`<a class="p-btn p-btn--plain" href="/admin/products">‹ All products</a>`,
    flash,
    body: html`
    <form class="p-form" method="post" action="${isNew ? '/admin/products' : `/admin/products/${product.id}`}">
      <div class="p-field">
        <label for="name">Name</label>
        <input class="p-input" id="name" name="name" value="${product?.name ?? ''}" placeholder="Flat White" required>
      </div>

      <div class="p-form__row">
        <div class="p-field">
          <label for="category_id">Category</label>
          <select class="p-select" id="category_id" name="category_id" data-codes="${JSON.stringify(nextCodes)}">
            ${categories.filter((c) => c.active || c.id === product?.category_id).map((c) => html`<option value="${c.id}" ${c.id === product?.category_id ? 'selected' : ''}>${c.name}</option>`)}
          </select>
        </div>
        <div class="p-field">
          <label for="price">Price (₼)</label>
          <input class="p-input num" id="price" name="price" value="${price}" placeholder="4.50" inputmode="decimal" required>
        </div>
      </div>

      <div class="p-field">
        <label for="sku">Code</label>
        <input class="p-input num" id="sku" name="sku" value="${product ? product.sku ?? '' : nextCodes[categories[0]?.id ?? 0] ?? ''}"
          placeholder="${product ? nextCodes[product.category_id] ?? '' : ''}" ${isNew ? 'data-auto-code' : ''}>
        <span class="p-field__hint">Fills in by itself from the category (Coffee → CF-09). You can change it; left empty, it is made when you save.</span>
      </div>

      <label class="p-check">
        <span>
          <span class="t-body">Count in stock</span><br>
          <span class="p-field__hint">For items sold by the piece, like desserts. Drinks use a recipe instead (below).</span>
        </span>
        <input class="p-switch" type="checkbox" name="track_stock" ${product?.track_stock ? 'checked' : ''}>
      </label>

      ${product?.track_stock ? html`
      <div class="p-field">
        <label for="unit_cost">Cost per piece (₼)</label>
        <input class="p-input num" id="unit_cost" name="unit_cost" value="${product.unit_cost ? (product.unit_cost / 100).toFixed(2) : ''}" inputmode="decimal" placeholder="e.g. 2.50">
        <span class="p-field__hint">Updates by itself when you enter “Paid ₼” on received goods (Counted items page).</span>
      </div>` : ''}

      <label class="p-check">
        <span>
          <span class="t-body">On the menu</span><br>
          <span class="p-field__hint">Turn off to hide it from the POS. Old receipts are kept.</span>
        </span>
        <input class="p-switch" type="checkbox" name="active" ${isNew || product?.active ? 'checked' : ''}>
      </label>

      <div class="p-form__actions">
        <a class="p-btn p-btn--plain" href="/admin/products">Cancel</a>
        <button class="p-btn p-btn--filled">${isNew ? 'Add product' : 'Save changes'}</button>
      </div>
    </form>

    ${product ? html`<div class="p-form__actions" style="justify-content:flex-start">${removeButton(`/admin/products/${product.id}/remove`, product.name)}</div>` : ''}

    ${product && recipe ? html`${recipeSection(product, recipe)}${product.track_stock ? '' : choicesSection(product, recipe.options)}` : isNew ? html`
    <p class="t-footnote t-secondary">After adding the product, you can set its recipe here.</p>` : ''}`,
  });
}

/** "Guest chooses": the POS asks for the syrups when this drink is sold (Lemonade). */
function choicesSection(product: Product, options: RecipeData['options']): SafeHtml {
  const word = (n: number) => (n === 0 ? 'Nothing' : n === 1 ? '1 syrup' : `${n} syrups`);
  return html`
  <section class="p-section">
    <h2>Guest chooses</h2>
    <p class="t-subhead t-secondary" style="margin:0">For drinks like lemonade: the POS asks which syrups go in, and only those leave stock. The rest (water, lemon) stays in the recipe above.</p>
    <form class="p-form" style="max-width:640px" method="post" action="/admin/products/${product.id}/choices">
      <div class="p-field">
        <span class="t-subhead t-secondary">How many?</span>
        <div class="p-choices">
          ${Array.from({ length: MAX_CHOICES + 1 }, (_, n) => html`<label class="p-choice"><input type="radio" name="count" value="${n}" ${n === product.choose_count ? 'checked' : ''}><span>${word(n)}</span></label>`)}
        </div>
      </div>
      <div class="p-field">
        <label for="choose_qty">How much of each (ml)</label>
        <input class="p-input num" id="choose_qty" name="qty" value="${product.choose_qty || 25}" inputmode="numeric">
      </div>
      <div class="p-field">
        <span class="t-subhead t-secondary">Which ones can be chosen?</span>
        <div class="p-choices">
          ${options.map((o) => html`<label class="p-choice"><input type="checkbox" name="ingredient" value="${o.id}" ${o.on ? 'checked' : ''}><span>${o.name}</span></label>`)}
        </div>
        <span class="p-field__hint">Blue = can be chosen. A new syrup you add later has to be turned on here.</span>
      </div>
      <div class="p-form__actions"><button class="p-btn p-btn--filled">Save</button></div>
    </form>
  </section>`;
}

/** Recipe: what one portion uses. Taken from ingredient stock on every sale and staff use. */
function recipeSection(product: Product, { lines, available, cost }: RecipeData): SafeHtml {
  const lineCost = new Map(cost.lines.map((l) => [l.name, l.cost]));
  const margin = marginPercent(product.price, cost.total);
  return html`
  <section class="p-section">
    <h2>Recipe</h2>
    <p class="t-subhead t-secondary" style="margin:0">What one ${product.name} uses. Every sale and staff use takes this from ingredient stock.</p>
    <div class="p-form" style="max-width:640px">
      ${lines.length === 0
        ? html`<p class="t-subhead t-secondary" style="margin:0">No ingredients yet. Add the first one below.</p>`
        : lines.map((l) => html`
      <div class="p-inline">
        <form class="p-inline" style="flex:1" method="post" action="/admin/products/${product.id}/recipe">
          <input type="hidden" name="ingredient_id" value="${l.ingredient_id}">
          <span class="t-headline" style="flex:1">${l.name}</span>
          <input class="p-input p-input--sm num p-qty" name="qty" value="${l.qty}" inputmode="numeric" aria-label="${l.name} in ${l.unit}">
          <span class="t-subhead t-secondary" style="width:32px">${l.unit}</span>
          <span class="t-subhead t-secondary num" style="width:72px;text-align:right">${lineCost.get(l.name) ? azn(lineCost.get(l.name)!) : 'no cost'}</span>
          <button class="p-btn p-btn--tinted p-btn--sm">Save</button>
        </form>
        <form method="post" action="/admin/products/${product.id}/recipe">
          <input type="hidden" name="ingredient_id" value="${l.ingredient_id}">
          <input type="hidden" name="qty" value="0">
          <button class="p-btn p-btn--plain p-btn--danger-text p-btn--sm" aria-label="Remove ${l.name}">Remove</button>
        </form>
      </div>`)}

      ${lines.length ? html`
      <div class="p-recipe-total">
        <span class="t-headline">Cost per portion</span>
        <span class="t-headline num">${azn(cost.total)}${margin !== null ? html` <span class="t-secondary">· margin ${margin}%</span>` : ''}</span>
      </div>
      ${cost.incomplete ? html`<p class="t-footnote" style="margin:0;color:var(--warning)">Some ingredients have no cost yet, so the real cost is higher. Add costs on the <a class="p-link" href="/admin/ingredients">Ingredients</a> page.</p>` : ''}` : ''}

      ${available.length === 0
        ? html`<p class="t-footnote t-secondary" style="margin:0">All ingredients are in the recipe. <a class="p-link" href="/admin/ingredients">Add a new ingredient</a>.</p>`
        : html`
      <form class="p-inline" method="post" action="/admin/products/${product.id}/recipe">
        <select class="p-select p-input--sm" name="ingredient_id" aria-label="Ingredient" style="flex:1;width:auto">
          ${available.map((i) => html`<option value="${i.id}">${i.name} (${i.unit}) · ${formatQty(i.stock_qty, i.unit)} in stock</option>`)}
        </select>
        <input class="p-input p-input--sm num p-qty" name="qty" inputmode="numeric" placeholder="Qty" aria-label="Quantity" required>
        <button class="p-btn p-btn--filled p-btn--sm">Add</button>
      </form>`}
    </div>
  </section>`;
}
