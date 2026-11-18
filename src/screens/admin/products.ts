// ─────────────────────────────────────────────────────────────
// ERP SCREEN: PRODUCTS  (address: /admin/products)
//   Product list by category, a "New product" button,
//   and adding / renaming categories at the bottom.
//   Product form: /admin/products/new and /admin/products/12
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, emptyState, type Flash } from './layout.ts';
import { azn } from '../../logic/money.ts';
import type { ProductRow } from '../../logic/catalog.ts';
import type { Category, Product } from '../../logic/types.ts';

export function productsScreen(categories: Category[], products: ProductRow[], flash: Flash | null): SafeHtml {
  return adminPage({
    title: 'Products',
    section: 'products',
    subtitle: `${products.filter((p) => p.active).length} on the menu · ${products.filter((p) => !p.active).length} hidden`,
    actions: html`<a class="p-btn p-btn--filled" href="/admin/products/new">New product</a>`,
    flash,
    body: html`
    ${categories.map((c) => {
      const items = products.filter((p) => p.category_id === c.id);
      return html`
    <section class="p-section">
      <h2>${c.name}</h2>
      ${items.length === 0 ? emptyState('No products', `Add one with “New product” and choose ${c.name}.`) : html`
      <div class="p-table-wrap">
        <table class="p-table">
          <thead><tr><th>Name</th><th>Code</th><th class="r">Price</th><th>Stock</th><th>Status</th><th></th></tr></thead>
          <tbody>
            ${items.map((p) => html`
            <tr class="${p.active ? '' : 'is-muted'}">
              <td class="t-headline">${p.name}</td>
              <td class="t-secondary num">${p.sku ?? '—'}</td>
              <td class="r">${azn(p.price)}</td>
              <td class="num">${p.track_stock ? `${p.stock_qty} left` : html`<span class="t-secondary">Not counted</span>`}</td>
              <td>${p.active ? html`<span class="p-badge p-badge--ready">On menu</span>` : html`<span class="p-badge">Hidden</span>`}</td>
              <td class="r"><a class="p-btn p-btn--plain p-btn--sm" href="/admin/products/${p.id}">Edit</a></td>
            </tr>`)}
          </tbody>
        </table>
      </div>`}
    </section>`;
    })}

    <section class="p-section">
      <h2>Categories</h2>
      <div class="p-form">
        ${categories.map((c) => html`
        <form class="p-inline" method="post" action="/admin/categories/${c.id}">
          <input class="p-input p-input--sm" name="name" value="${c.name}" aria-label="Category name" required>
          <button class="p-btn p-btn--tinted p-btn--sm">Rename</button>
        </form>`)}
        <form class="p-inline" method="post" action="/admin/categories">
          <input class="p-input p-input--sm" name="name" placeholder="New category, e.g. Breakfast" aria-label="New category name" required>
          <button class="p-btn p-btn--filled p-btn--sm">Add category</button>
        </form>
      </div>
    </section>`,
  });
}

/** New product or edit form. */
export function productFormScreen(categories: Category[], product: Product | null, flash: Flash | null): SafeHtml {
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
          <select class="p-select" id="category_id" name="category_id">
            ${categories.map((c) => html`<option value="${c.id}" ${c.id === product?.category_id ? 'selected' : ''}>${c.name}</option>`)}
          </select>
        </div>
        <div class="p-field">
          <label for="price">Price (₼)</label>
          <input class="p-input num" id="price" name="price" value="${price}" placeholder="4.50" inputmode="decimal" required>
        </div>
      </div>

      <div class="p-field">
        <label for="sku">Code (optional)</label>
        <input class="p-input num" id="sku" name="sku" value="${product?.sku ?? ''}" placeholder="KF-09">
      </div>

      <label class="p-check">
        <span>
          <span class="t-body">Count in stock</span><br>
          <span class="p-field__hint">For items sold by the piece, like desserts. Drinks will use recipes later.</span>
        </span>
        <input class="p-switch" type="checkbox" name="track_stock" ${product?.track_stock ? 'checked' : ''}>
      </label>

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
    </form>`,
  });
}
