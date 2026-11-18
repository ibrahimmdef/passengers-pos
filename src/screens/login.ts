// ─────────────────────────────────────────────────────────────
// SCREENS: LOGIN  (addresses: /pos/login, /pos/login/:id, /setup)
//   1. Who are you?  → a card per person
//   2. PIN pad       → 4–6 digits, OK
//   First run: /setup asks for the admin's name and PIN.
// The PIN pad logic is in public/js/pos.js → initPinPad()
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from './html.ts';
import { page, type Flash } from './layout.ts';
import type { User } from '../logic/auth.ts';

const PIN_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', '⌫'];

function initials(name: string): string {
  return name.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 2).toUpperCase();
}

/** Step 1: tap your name. */
export function loginScreen(users: User[], next: string, flash: Flash | null): SafeHtml {
  return page({
    title: 'Log in',
    theme: 'dark',
    flash,
    body: html`
<main class="p-auth">
  <div class="p-auth__head">
    <span class="p-wordmark p-auth__brand">PASSENGERS</span>
    <h1 class="t-title1">Who’s working?</h1>
  </div>
  <div class="p-people">
    ${users.map((u) => html`
    <a class="p-person" href="/pos/login/${u.id}?next=${encodeURIComponent(next)}">
      <span class="p-person__avatar" aria-hidden="true">${initials(u.name)}</span>
      <span class="t-headline">${u.name}</span>
      <span class="t-footnote t-secondary">${u.role === 'admin' ? 'Admin' : 'Cashier'}</span>
    </a>`)}
  </div>
  <p class="t-footnote t-secondary">Not on the list? Ask an admin to add you in ERP → Users.</p>
</main>`,
  });
}

/** Step 2: type the PIN. */
export function pinScreen(user: User, next: string, flash: Flash | null): SafeHtml {
  return page({
    title: user.name,
    theme: 'dark',
    flash,
    body: html`
<main class="p-auth">
  <div class="p-auth__head">
    <span class="p-person__avatar p-person__avatar--lg" aria-hidden="true">${initials(user.name)}</span>
    <h1 class="t-title1">${user.name}</h1>
    <p class="t-subhead t-secondary">Enter your PIN</p>
  </div>
  <form class="p-pin" method="post" action="/pos/login/${user.id}" data-pin>
    <input type="hidden" name="next" value="${next}">
    <input type="password" name="pin" class="p-pin__input" inputmode="numeric" autocomplete="off" maxlength="6" aria-label="PIN" autofocus>
    <div class="p-pin__dots" aria-hidden="true">${[0, 1, 2, 3, 4, 5].map(() => html`<span></span>`)}</div>
    <div class="p-numpad">
      ${PIN_KEYS.map((k) => k === 'clear'
        ? html`<button type="button" class="p-key p-key--fn" data-pin-key="clear">Clear</button>`
        : html`<button type="button" class="p-key num" data-pin-key="${k}" aria-label="${k === '⌫' ? 'Delete' : k}">${k}</button>`)}
    </div>
    <button class="p-btn p-btn--filled p-btn--lg p-btn--block" data-pin-ok disabled>Log in</button>
    <a class="p-btn p-btn--plain p-btn--block" href="/pos/login">‹ Someone else</a>
  </form>
</main>`,
  });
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
