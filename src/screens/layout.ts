// ─────────────────────────────────────────────────────────────
// PAGE FRAME: the parts every screen shares
// (<head>, CSS, htmx, top bar).
// ─────────────────────────────────────────────────────────────
import { html, type Content, type SafeHtml } from './html.ts';

interface PageOptions {
  title: string;
  /** 'dark' = always dark (POS); empty = follow the computer's theme */
  theme?: 'dark' | 'light';
  body: Content;
}

export function page({ title, theme, body }: PageOptions): SafeHtml {
  return html`<!doctype html>
<html lang="en" ${theme ? html`data-theme="${theme}"` : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Passengers</title>
<link rel="stylesheet" href="/vendor/inter/wght.css">
<link rel="stylesheet" href="/css/tokens.css">
<link rel="stylesheet" href="/css/components.css">
<script src="/vendor/htmx/htmx.min.js" defer></script>
<script src="/js/pos.js" defer></script>
</head>
<body>
${body}
<div id="sheet-root"></div>
<div id="toasts" class="p-toasts" aria-live="polite"></div>
</body>
</html>`;
}

/** Top bar: logo or "‹ Tables" on the left, screen name, shift and clock on the right. */
export function navbar(title: string, back?: { href: string; label: string }): SafeHtml {
  return html`
  <header class="p-navbar">
    ${back
      ? html`<a class="p-btn p-btn--plain p-back" href="${back.href}">‹ ${back.label}</a>`
      : html`<span class="p-wordmark" aria-label="Passengers">PASSENGERS</span>`}
    <span class="t-headline pos__title">${title}</span>
    <span class="p-navbar__spacer"></span>
    ${back ? '' : html`<a class="p-btn p-btn--plain p-btn--sm" href="/admin">ERP</a>`}
    <span class="p-badge p-badge--ready">Shift open</span>
    <span class="t-subhead t-secondary">Cashier</span>
    <time class="t-headline num" id="clock"></time>
  </header>`;
}
