// ─────────────────────────────────────────────────────────────
// ERP PANEL FRAME
//   Menu on the left (Dashboard, Sales, Products, Ingredients, Stock, Tables, Staff use),
//   page content on the right. Follows the computer's light/dark theme.
// ─────────────────────────────────────────────────────────────
import { html, type Content, type SafeHtml } from '../html.ts';
import { page } from '../layout.ts';

export type AdminSection = 'dashboard' | 'sales' | 'products' | 'ingredients' | 'stock' | 'tables' | 'staff';

const MENU: { group: string; items: { id: AdminSection; label: string; href: string }[] }[] = [
  { group: 'Overview', items: [
    { id: 'dashboard', label: 'Dashboard', href: '/admin' },
    { id: 'sales', label: 'Sales', href: '/admin/sales' },
  ] },
  { group: 'Menu & stock', items: [
    { id: 'products', label: 'Products', href: '/admin/products' },
    { id: 'ingredients', label: 'Ingredients', href: '/admin/ingredients' },
    { id: 'stock', label: 'Counted items', href: '/admin/stock' },
  ] },
  { group: 'Café', items: [
    { id: 'tables', label: 'Tables', href: '/admin/tables' },
    { id: 'staff', label: 'Staff use', href: '/admin/staff' },
  ] },
];

/** Toast after a form: "Saved" (green) or an error (red). */
export interface Flash {
  message: string;
  tone: 'ready' | 'danger';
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
    body: html`
<div class="p-admin">
  <nav class="p-sidebar" aria-label="ERP">
    <span class="p-wordmark p-sidebar__brand">PASSENGERS</span>
    ${MENU.map((group) => html`
      <h6>${group.group}</h6>
      ${group.items.map((item) => html`
        <a href="${item.href}" ${item.id === section ? html`aria-current="page"` : ''}>${item.label}</a>`)}`)}
    <a class="p-sidebar__pos" href="/pos">Open POS ›</a>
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
${flash ? html`<template id="initial-toast" data-tone="${flash.tone}">${flash.message}</template>` : ''}`,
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

/** Empty state: "No sales yet today" */
export function emptyState(title: string, text: string): SafeHtml {
  return html`
  <div class="p-empty">
    <p class="t-headline">${title}</p>
    <p class="t-subhead t-secondary">${text}</p>
  </div>`;
}
