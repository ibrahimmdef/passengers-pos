// ─────────────────────────────────────────────────────────────
// SCREEN: SOMETHING WENT WRONG / NOT FOUND
//   Shown when a page is opened directly (not by htmx) and fails,
//   e.g. an old link to a product that no longer exists.
//   htmx requests still get plain text, which pos.js shows as a red toast.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import { page } from './layout.ts';

export function errorScreen(message: string): SafeHtml {
  return page({
    title: 'Not possible',
    body: html`
<main class="p-auth">
  <div class="p-auth__head">
    <span class="p-wordmark p-auth__brand">PASSENGERS</span>
    <h1 class="t-title1">${message}</h1>
    <p class="t-subhead t-secondary">Go back and try again.</p>
  </div>
  <div class="p-inline" style="justify-content:center">
    <button type="button" class="p-btn p-btn--tinted" onclick="history.back()">‹ Back</button>
    <a class="p-btn p-btn--plain" href="/pos">POS</a>
    <a class="p-btn p-btn--plain" href="/admin">ERP</a>
  </div>
</main>`,
  });
}
