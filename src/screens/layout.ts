// ─────────────────────────────────────────────────────────────
// PAGE FRAME: the parts every screen shares
// (<head>, CSS, htmx, top bar, toasts).
// ─────────────────────────────────────────────────────────────
import { html, type Content, type SafeHtml } from './html.ts';
import { language } from '../lang/index.ts';
import type { User } from '../logic/auth.ts';
import type { Shift } from '../logic/shifts.ts';

/** Toast shown when the page opens: "Saved" (green) or an error (red). */
export interface Flash {
  message: string;
  tone: 'ready' | 'danger';
}

/** Who is working and in which shift — shown in the POS top bar. */
export interface PosContext {
  user: User;
  shift: Shift;
  /** Print jobs that failed (printer off, no paper …) */
  printFailures: number;
}

/** Minutes without a touch before the POS locks itself */
export const IDLE_LOCK_MINUTES = 10;

interface PageOptions {
  title: string;
  /** 'dark' = always dark (POS); empty = follow the computer's theme */
  theme?: 'dark' | 'light';
  body: Content;
  flash?: Flash | null;
  /** Lock the screen after IDLE_LOCK_MINUTES without a touch (POS work screens) */
  idleLock?: boolean;
}

export function page({ title, theme, body, flash, idleLock }: PageOptions): SafeHtml {
  return html`<!doctype html>
<html lang="${language()}" ${theme ? html`data-theme="${theme}"` : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Passengers</title>
<link rel="stylesheet" href="/vendor/inter/wght.css">
<link rel="stylesheet" href="/css/tokens.css">
<link rel="stylesheet" href="/css/components.css">
<script>/* ERP "Larger text" is remembered per computer (see pos.js) */try{if(localStorage.getItem('erp-size')==='large')document.documentElement.classList.add('is-large')}catch(e){}
/* ERP money is hidden (dots) until "Show amounts" is pressed; the login screen hides it again (see pos.js) */try{if(location.pathname.startsWith('/pos/login'))sessionStorage.removeItem('erp-amounts');if(sessionStorage.getItem('erp-amounts')!=='shown')document.documentElement.classList.add('is-private')}catch(e){document.documentElement.classList.add('is-private')}</script>
<script src="/vendor/htmx/htmx.min.js" defer></script>
<script src="/js/pos.js" defer></script>
</head>
<body ${idleLock ? html`data-idle-lock="${IDLE_LOCK_MINUTES * 60}"` : ''}>
${body}
<div id="sheet-root"></div>
<div id="toasts" class="p-toasts" aria-live="polite"></div>
${flash ? html`<template id="initial-toast" data-tone="${flash.tone}">${flash.message}</template>` : ''}
</body>
</html>`;
}

/** ?saved=... / ?error=... in the URL → toast */
export function flashFrom(query: { saved?: string; error?: string; done?: string }): Flash | null {
  if (query.error) return { message: query.error, tone: 'danger' };
  if (query.saved) return { message: query.saved, tone: 'ready' };
  return null;
}

/**
 * POS top bar: logo or "‹ Tables" on the left, then the screen name.
 * Right side: ERP (admins), Cash out, Reports, Close shift, shift number, who is logged in (tap to switch user), Lock, clock.
 */
export function navbar(title: string, ctx: PosContext, back?: { href: string; label: string }): SafeHtml {
  return html`
  <header class="p-navbar">
    ${back
      ? html`<a class="p-btn p-btn--plain p-back" href="${back.href}">‹ ${back.label}</a>`
      : html`<span class="p-wordmark" aria-label="Passengers">PASSENGERS</span>`}
    <span class="t-headline pos__title">${title}</span>
    <span class="p-navbar__spacer"></span>
    ${back ? '' : html`
      ${ctx.user.role === 'admin' ? html`<a class="p-btn p-btn--plain p-btn--sm" href="/admin">ERP</a>` : ''}
      <button class="p-btn p-btn--plain p-btn--sm" hx-get="/pos/cash-out" hx-target="#sheet-root">Cash out</button>
      <a class="p-btn p-btn--plain p-btn--sm" href="/pos/reports">Reports</a>
      <a class="p-btn p-btn--plain p-btn--sm" href="/pos/shift/close">Close shift</a>`}
    ${ctx.printFailures ? html`
    <form method="post" action="/pos/print/retry">
      <button class="p-btn p-btn--destructive p-btn--sm" title="Check the printer (power, paper, cable), then tap to print again">
        Printer: ${ctx.printFailures} not printed · Retry</button>
    </form>` : ''}
    <span class="p-badge p-badge--ready num">Shift ${ctx.shift.shift_no}</span>
    <button class="p-btn p-btn--tinted p-btn--sm p-user-btn" hx-get="/pos/switch" hx-target="#sheet-root" title="Switch user">
      <span class="p-user-btn__dot" aria-hidden="true"></span>${ctx.user.name}
    </button>
    <form method="post" action="/pos/lock"><button class="p-btn p-btn--tinted p-btn--sm">Lock</button></form>
    <time class="t-headline num" id="clock"></time>
  </header>`;
}
