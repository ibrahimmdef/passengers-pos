// ─────────────────────────────────────────────────────────────
// ERP PANEL FRAME
//   Menu on the left (Dashboard, Monthly report, Period report, Sales, Shifts, Expenses, Cash & bank, Suppliers, Products, Ingredients,
//   Counted items, Usage, Tables, Staff use, Users, Settings, Change log),
//   page content on the right. Follows the computer's light/dark theme.
//   Links and forms inside the ERP swap only the page content (htmx boost), so
//   the screen does not flash or jump; POS and Lock load a full page.
//   Money shows as dots when the ERP opens (someone may be looking); the eye next to PASSENGERS
//   shows them until the ERP is locked or the browser is closed.
//   Menu items can be hidden in ERP → Settings (Dashboard and Settings always stay).
//   "Larger text" (ERP → Settings) makes the ERP bigger on this computer only (for a big monitor).
// ─────────────────────────────────────────────────────────────
import { html, type Content, type SafeHtml } from '../html.ts';
import { page, type Flash } from '../layout.ts';

export type { Flash };

export type AdminSection = 'dashboard' | 'month' | 'period' | 'sales' | 'shifts' | 'expenses' | 'suppliers' | 'products' | 'ingredients' | 'stock' | 'usage' | 'cash' | 'tables' | 'staff' | 'users' | 'settings' | 'log';

export const MENU: { group: string; items: { id: AdminSection; label: string; href: string }[] }[] = [
  { group: 'Overview', items: [
    { id: 'dashboard', label: 'Dashboard', href: '/admin' },
    { id: 'month', label: 'Monthly report', href: '/admin/month' },
    { id: 'period', label: 'Period report', href: '/admin/period' },
    { id: 'sales', label: 'Sales', href: '/admin/sales' },
    { id: 'shifts', label: 'Shifts', href: '/admin/shifts' },
  ] },
  { group: 'Money', items: [
    { id: 'expenses', label: 'Expenses', href: '/admin/expenses' },
    { id: 'cash', label: 'Cash & bank', href: '/admin/cash' },
    { id: 'suppliers', label: 'Suppliers', href: '/admin/suppliers' },
  ] },
  { group: 'Menu & stock', items: [
    { id: 'products', label: 'Products', href: '/admin/products' },
    { id: 'ingredients', label: 'Ingredients', href: '/admin/ingredients' },
    { id: 'stock', label: 'Counted items', href: '/admin/stock' },
    { id: 'usage', label: 'Usage & stock history', href: '/admin/usage' },
  ] },
  { group: 'Café', items: [
    { id: 'tables', label: 'Tables', href: '/admin/tables' },
    { id: 'staff', label: 'Staff use', href: '/admin/staff' },
    { id: 'users', label: 'Users', href: '/admin/users' },
    { id: 'settings', label: 'Settings', href: '/admin/settings' },
    { id: 'log', label: 'Change log', href: '/admin/log' },
  ] },
];


/** These are always in the menu (you could not get back to Settings otherwise) */
export const ALWAYS_SHOWN: AdminSection[] = ['dashboard', 'settings'];

/** Menu items hidden in ERP → Settings. Set before each ERP page (routes/admin.ts). */
let hiddenMenu = new Set<string>();
export function setHiddenMenu(list: string): void {
  hiddenMenu = new Set(list.split(',').map((s) => s.trim()).filter((s) => s && !ALWAYS_SHOWN.includes(s as AdminSection)));
}

interface AdminPageOptions {
  title: string;
  section: AdminSection;
  /** Short line under the title */
  subtitle?: string;
  /** Button or link to the right of the title */
  actions?: Content;
  flash?: Flash | null;
  body: Content;
}

export function adminPage({ title, section, subtitle, actions, flash, body }: AdminPageOptions): SafeHtml {
  return page({
    title,
    flash,
    body: html`
<div class="p-admin" hx-boost="true">
  <nav class="p-sidebar" aria-label="ERP">
    <div class="p-sidebar__brand">
      <span class="p-wordmark">PASSENGERS</span>
      <button type="button" class="p-sidebar__eye" data-erp-amounts aria-label="Show amounts" title="Show amounts">
        <svg class="p-eye--show" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>
        <svg class="p-eye--hide" viewBox="0 0 24 24" aria-hidden="true"><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-2.6 3.5M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7a10 10 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/></svg>
      </button>
    </div>
    ${MENU.map((group) => ({ ...group, items: group.items.filter((i) => !hiddenMenu.has(i.id) || i.id === section) })).filter((g) => g.items.length).map((group) => html`
      <h6>${group.group}</h6>
      ${group.items.map((item) => html`
        <a href="${item.href}" ${item.id === section ? html`aria-current="page"` : ''}>${item.label}</a>`)}`)}
    <a class="p-sidebar__pos" href="/pos" hx-boost="false">Open POS ›</a>
    <form method="post" action="/pos/lock" hx-boost="false"><button class="p-btn p-btn--plain p-btn--sm p-sidebar__lock">Lock</button></form>
  </nav>

  <main class="p-admin__main">
    <div class="p-page__head">
      <div>
        <h1 class="t-large-title">${title}</h1>
        ${subtitle ? html`<p class="t-subhead t-secondary">${subtitle}</p>` : ''}
      </div>
      ${actions ?? ''}
    </div>
    ${body}
  </main>
</div>
`,
  });
}

/** Number card: "Sales today · 412.50 ₼ · 38 orders" */
export function statCard(label: string, value: string, note?: string): SafeHtml {
  return html`
  <div class="p-stat">
    <span class="t-footnote t-secondary">${label}</span>
    <span class="p-stat__value num">${value}</span>
    ${note ? html`<span class="t-footnote t-secondary num">${note}</span>` : ''}
  </div>`;
}

/**
 * Search for a long list: a round icon button that opens into a field when pressed. While you type, rows
 * (or tick boxes) that don't match are hidden (pos.js). One per page; short lists don't get one.
 */
export function searchBox(label: string, count: number): SafeHtml | '' {
  if (count < 8) return '';
  return html`
  <label class="p-search" title="${label}">
    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
    <input type="search" data-search placeholder="${label}" aria-label="${label}" autocomplete="off" spellcheck="false">
  </label>`;
}

/** Goes right after the searched list: shown when nothing matches. */
export const searchNone = () => html`<p class="t-subhead t-secondary" data-search-none hidden>Nothing found. Try a shorter word.</p>`;

/** Empty state: "No sales yet today" */
export function emptyState(title: string, text: string): SafeHtml {
  return html`
  <div class="p-empty">
    <p class="t-headline">${title}</p>
    <p class="t-subhead t-secondary">${text}</p>
  </div>`;
}

/** "Remove" button: deleted if never used, otherwise only hidden (see logic/remove.ts). Asks first. */
export function removeButton(action: string, what: string): SafeHtml {
  return html`
  <form method="post" action="${action}" data-ask="Remove ${what}? If it was never used it is deleted; if it has history it is only hidden.">
    <button class="p-btn p-btn--plain p-btn--sm p-btn--danger-text">Remove</button>
  </form>`;
}
