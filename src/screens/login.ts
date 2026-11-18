// ─────────────────────────────────────────────────────────────
// SCREENS: LOGIN  (addresses: /pos/login, /pos/login/:id, /setup)
//
//   One screen, two sides:
//     left  → clock, "Who's working?", a card per person
//     right → PIN pad for the chosen person
//   "ERP login" at the bottom shows admins only and goes straight to the ERP
//   after the PIN (no shift needed).
//
//   The same PIN pad is used in the "Switch user" sheet inside the POS.
//   First run: /setup asks for the admin's name and PIN.
//   PIN pad logic: public/js/pos.js → PIN pad section
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import { page, type Flash } from './layout.ts';
import type { User } from '../logic/auth.ts';

const PIN_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', '⌫'];

export function initials(name: string): string {
  return name.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 2).toUpperCase();
}

/** A person card. `href` for a normal link, `hxGet` to load into the switch sheet. */
export function personCard(u: User, opts: { href?: string; hxGet?: string; selected?: boolean }): SafeHtml {
  const attrs = opts.hxGet
    ? html`href="#" hx-get="${opts.hxGet}" hx-target="#sheet-root"`
    : html`href="${opts.href ?? '#'}"`;
  return html`
  <a class="p-person ${opts.selected ? 'is-selected' : ''}" ${attrs} ${opts.selected ? html`aria-current="true"` : ''}>
    <span class="p-person__avatar" aria-hidden="true">${initials(u.name)}</span>
    <span class="t-headline">${u.name}</span>
    <span class="t-footnote t-secondary">${u.role === 'admin' ? 'Admin' : 'Cashier'}</span>
  </a>`;
}

/**
 * PIN pad for one person.
 *   plain form  → normal POST (login screen)
 *   htmx: true  → hx-post (switch-user sheet, stays on the same page)
 */
export function pinPad(
  user: User, action: string,
  opts: { next?: string; htmx?: boolean; submitLabel?: string; hidden?: Record<string, string> } = {},
): SafeHtml {
  return html`
  <form class="p-pin" method="post" action="${action}" ${opts.htmx ? html`hx-post="${action}" hx-swap="none"` : ''} data-pin>
    ${opts.next ? html`<input type="hidden" name="next" value="${opts.next}">` : ''}
    ${Object.entries(opts.hidden ?? {}).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}
    <div class="p-pin__who">
      <span class="p-person__avatar p-person__avatar--lg" aria-hidden="true">${initials(user.name)}</span>
      <span class="t-title2">${user.name}</span>
      <span class="t-subhead t-secondary">Enter your PIN</span>
    </div>
    <input type="password" name="pin" class="p-pin__input" inputmode="numeric" autocomplete="off" maxlength="6" aria-label="PIN">
    <div class="p-pin__dots" aria-hidden="true">${[0, 1, 2, 3, 4, 5].map(() => html`<span></span>`)}</div>
    <div class="p-numpad">
      ${PIN_KEYS.map((k) => k === 'clear'
        ? html`<button type="button" class="p-key p-key--fn" data-pin-key="clear">Clear</button>`
        : html`<button type="button" class="p-key num" data-pin-key="${k}" aria-label="${k === '⌫' ? 'Delete' : k}">${k}</button>`)}
    </div>
    <button class="p-btn p-btn--filled p-btn--lg p-btn--block" data-pin-ok disabled>${opts.submitLabel ?? 'Log in'}</button>
  </form>`;
}

interface LoginData {
  users: User[];
  selected: User | null;
  next: string;
  flash: Flash | null;
}

export function loginScreen({ users, selected, next, flash }: LoginData): SafeHtml {
  const forErp = next.startsWith('/admin');
  const people = forErp ? users.filter((u) => u.role === 'admin') : users;
  const link = (u: User) => `/pos/login/${u.id}?next=${encodeURIComponent(next)}`;

  return page({
    title: forErp ? 'ERP login' : 'Log in',
    theme: 'dark',
    flash,
    body: html`
<main class="p-login">
  <section class="p-login__people">
    <div class="p-login__brand">
      <span class="p-wordmark">PASSENGERS</span>
      <time class="p-login__clock num" id="clock"></time>
      <span class="t-subhead t-secondary" id="today"></span>
    </div>
    <h1 class="t-title1">${forErp ? 'ERP — admins only' : 'Who’s working?'}</h1>
    <div class="p-people">
      ${people.map((u) => personCard(u, { href: link(u), selected: selected?.id === u.id }))}
    </div>
    <p class="p-login__switch t-subhead">
      ${forErp
        ? html`<a class="p-link" href="/pos/login">‹ Back to the POS login</a>`
        : html`<span class="t-secondary">Admin?</span> <a class="p-link" href="/pos/login?next=%2Fadmin">ERP login ›</a>`}
    </p>
  </section>

  <section class="p-login__pad">
    ${selected
      ? pinPad(selected, `/pos/login/${selected.id}`, { next, submitLabel: forErp ? 'Open ERP' : 'Log in' })
      : html`
    <div class="p-login__hint">
      <span class="p-person__avatar p-person__avatar--lg" aria-hidden="true">?</span>
      <p class="t-title3">Tap your name</p>
      <p class="t-subhead t-secondary">Then enter your PIN here.</p>
    </div>`}
  </section>
</main>`,
  });
}

/** Sheet inside the POS: pick someone else, then their PIN. Stays on the same page. */
export function switchUserSheet(users: User[], current: User, selected: User | null): SafeHtml {
  return html`
<div class="p-sheet-backdrop" data-close></div>
<div class="p-sheet p-switch-user" role="dialog" aria-modal="true" aria-label="Switch user">
  <div class="p-pay__head">
    <h2 class="t-title2">Switch user</h2>
    <button type="button" class="p-btn p-btn--plain" data-close>Close</button>
  </div>
  ${selected
    ? html`
  ${pinPad(selected, `/pos/switch/${selected.id}`, { htmx: true, submitLabel: `Switch to ${selected.name}` })}
  <button type="button" class="p-btn p-btn--plain p-btn--block" hx-get="/pos/switch" hx-target="#sheet-root">‹ Someone else</button>`
    : html`
  <p class="t-subhead t-secondary" style="margin:0">Now: <strong>${current.name}</strong>. Who takes over?</p>
  <div class="p-people p-people--sheet">
    ${users.filter((u) => u.id !== current.id).map((u) => personCard(u, { hxGet: `/pos/switch/${u.id}` }))}
  </div>`}
</div>`;
}

/** First run: create the admin. */
export function setupScreen(flash: Flash | null): SafeHtml {
  return page({
    title: 'Set up',
    theme: 'dark',
    flash,
    body: html`
<main class="p-auth">
  <div class="p-auth__head">
    <span class="p-wordmark p-auth__brand">PASSENGERS</span>
    <h1 class="t-title1">Welcome</h1>
    <p class="t-subhead t-secondary">Create the admin login. The admin can open the ERP and add cashiers.</p>
  </div>
  <form class="p-form" method="post" action="/setup" style="width:100%;max-width:380px">
    <div class="p-field">
      <label for="name">Your name</label>
      <input class="p-input" id="name" name="name" placeholder="e.g. Aysel" required autofocus>
    </div>
    <div class="p-field">
      <label for="pin">PIN (4–6 digits)</label>
      <input class="p-input num" id="pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" required>
    </div>
    <div class="p-field">
      <label for="pin2">PIN again</label>
      <input class="p-input num" id="pin2" name="pin2" type="password" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" required>
      <span class="p-field__hint">Remember it — nobody can see it later, only change it.</span>
    </div>
    <button class="p-btn p-btn--filled p-btn--lg p-btn--block">Create admin</button>
  </form>
</main>`,
  });
}
