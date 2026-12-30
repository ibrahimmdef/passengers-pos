// ─────────────────────────────────────────────────────────────
// BROWSER SIDE OF THE POS
//   • clock • toasts (green / red) • "Cancel order" confirmation
//   • ERP: pages swap without a full reload, scroll stays on the same page
//   • payment sheet: Cash/Card, numpad, change calculation
// Browsers can’t run TypeScript directly, so this file is JS.
// ─────────────────────────────────────────────────────────────
(() => {
  // same as azn() in src/logic/money.ts: 1840 → "18.40 ₼"
  const azn = (q) => {
    const [int, frac] = (Math.abs(q) / 100).toFixed(2).split('.');
    return `${q < 0 ? '−' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac} ₼`;
  };
  // texts this file writes itself; the rest of the page is translated by the server (src/lang)
  const AZ = {
    'Can’t reach the POS server. Check that it is running.': 'Kassa serverinə qoşulmaq olmur. İşlədiyini yoxlayın.',
    'Tick what came and write how much. Nothing was saved.': 'Gələn malları işarələyin və miqdarını yazın. Heç nə yadda saxlanmadı.',
    'write how much came. Nothing was saved.': 'nə qədər gəldiyini yazın. Heç nə yadda saxlanmadı.',
    'Normal text': 'Adi mətn', 'Larger text': 'Böyük mətn',
    'Show amounts': 'Məbləğləri göstər', 'Hide amounts': 'Məbləğləri gizlət',
    'Exact': 'Düz', 'Choose {0} more': 'Daha {0} seçin', 'Add to order': 'Sifarişə əlavə et',
    'Card part': 'Kart hissəsi', 'Cash part': 'Nağd hissə', 'Received': 'Alınan', 'Change': 'Qaytarılan',
  };
  const inAz = () => document.documentElement.lang === 'az';
  const say = (text) => (inAz() && AZ[text]) || text;
  const sheetRoot = () => document.getElementById('sheet-root');

  // clock (24h, Baku)
  const clock = document.getElementById('clock');
  const tick = () => {
    if (clock) clock.textContent = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Baku' });
  };
  tick();
  setInterval(tick, 15000);

  // toasts disappear after 4 seconds
  function showToast(text, tone = 'ready') {
    const el = document.createElement('div');
    el.className = `p-toast p-toast--${tone}`;
    el.setAttribute('role', 'status');
    el.textContent = text;
    document.getElementById('toasts').append(el);
    setTimeout(() => el.remove(), 4000);
  }
  // toast that came with the page (?saved= / ?error=); also after an ERP page swap
  function initialToast() {
    const initial = document.getElementById('initial-toast');
    if (!initial) return;
    initial.remove();
    showToast(initial.content.textContent.trim(), initial.dataset.tone || 'ready');
    // drop ?saved= / ?error= from the address so a refresh doesn't repeat the toast (keep ?month= etc.)
    const url = new URL(location.href);
    ['saved', 'error', 'done'].forEach((k) => url.searchParams.delete(k));
    history.replaceState(history.state, '', url.pathname + url.search);
  }
  initialToast();

  // server can show a toast with the HX-Trigger header: {"toast": "Sent to the bar"}
  document.body.addEventListener('toast', (e) => showToast(e.detail.value));

  const OFFLINE = say('Can’t reach the POS server. Check that it is running.');
  document.body.addEventListener('htmx:responseError', (e) => {
    const xhr = e.detail.xhr;
    showToast(xhr.status === 422 ? xhr.responseText : OFFLINE, 'danger');
  });
  document.body.addEventListener('htmx:sendError', () => showToast(OFFLINE, 'danger'));

  // sheet: open / close
  const closeSheet = () => { if (sheetRoot()) sheetRoot().innerHTML = ''; };
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-confirm="void"]')) {
      const tpl = document.getElementById('confirm-void');
      sheetRoot().replaceChildren(tpl.content.cloneNode(true));
      htmx.process(sheetRoot());
      return;
    }
    if (e.target.closest('[data-close]')) closeSheet();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

  // a sheet that arrives with an [autofocus] field (e.g. Cash out amount): put the cursor there
  document.body.addEventListener('htmx:afterSwap', (e) => {
    if (e.detail.target === sheetRoot()) sheetRoot().querySelector('[autofocus]')?.focus();
  });

  // Small numpad in a form [data-numpad] (discount % or ₼): writes the typed number
  // into the form's hidden input and shows it; the submit button waits for a number.
  document.addEventListener('click', (e) => {
    const key = e.target.closest('[data-np-key]');
    const form = key?.closest('[data-numpad]');
    if (!form) return;
    const input = form.querySelector('input[type=hidden]');
    const decimals = Number(form.dataset.maxDecimals);
    let v = input.value;
    const k = key.dataset.npKey;
    if (k === '⌫') v = v.slice(0, -1);
    else if (k === '.') { if (decimals && !v.includes('.')) v = (v || '0') + '.'; }
    else if (!(v.includes('.') && v.split('.')[1].length >= decimals) && v.length < 7) v = v === '0' ? k : v + k;
    if (!decimals && Number(v) > 100) v = '100';
    input.value = v;
    form.querySelector('[data-np-out]').textContent = (v || '0') + form.dataset.suffix;
    form.querySelector('[data-np-submit]').disabled = !(Number(v) > 0);
  });

  // red "Running low" box: OK hides it
  document.addEventListener('click', (e) => { if (e.target.closest('[data-dismiss-low]')) e.target.closest('.p-low')?.remove(); });

  // the server closes a sheet with HX-Trigger {"close-sheet": true} (e.g. after Apply discount)
  document.body.addEventListener('close-sheet', closeSheet);

  // ERP "Larger text" / "Normal text": remembered in this browser only, so a big
  // monitor can use large text while a notebook keeps the normal size
  const sizeLabel = () => {
    const btn = document.querySelector('[data-erp-size]');
    if (btn) btn.textContent = document.documentElement.classList.contains('is-large') ? say('Normal text') : say('Larger text');
  };
  sizeLabel();
  document.body.addEventListener('htmx:afterSettle', sizeLabel);   // the button is on ERP → Settings

  // ERP eye (next to PASSENGERS) = show / hide amounts: money starts hidden as ••••• (someone may be watching).
  // Shown stays shown in this browser tab until the ERP is locked (the login screen hides it again).
  // Only the amounts are swapped ("Ingredients 412.50 ₼" → "Ingredients •••••"): labels, counts,
  // dates and names stay readable; buttons and form fields are left alone.
  const MONEY = /[−-]?\d[\d,]*(?:\.\d+)?\s?₼/g;
  const SKIP = 'button, select, option, textarea, input, script, template';
  const isPrivate = () => document.documentElement.classList.contains('is-private');
  let hiddenTexts = [];   // [text node, original text]
  const applyAmounts = () => {
    const main = document.querySelector('.p-admin__main');
    if (!main) return;
    if (isPrivate()) {
      const walk = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (!n.data.includes('₼') || n.parentElement?.closest(SKIP)) continue;
        hiddenTexts.push([n, n.data]);
        n.data = n.data.replace(MONEY, '•••••');
      }
    } else {
      for (const [n, text] of hiddenTexts) if (n.isConnected) n.data = text;
      hiddenTexts = [];
    }
    const btn = document.querySelector('[data-erp-amounts]');   // the eye next to PASSENGERS
    if (btn) btn.title = btn.ariaLabel = isPrivate() ? say('Show amounts') : say('Hide amounts');
  };
  applyAmounts();
  document.body.addEventListener('htmx:afterSettle', applyAmounts);
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-erp-amounts]')) return;
    const hidden = document.documentElement.classList.toggle('is-private');
    try { sessionStorage.setItem('erp-amounts', hidden ? 'hidden' : 'shown'); } catch { /* private window */ }
    applyAmounts();
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-erp-size]')) return;
    const large = document.documentElement.classList.toggle('is-large');
    try { localStorage.setItem('erp-size', large ? 'large' : 'normal'); } catch { /* private window: works until reload */ }
    sizeLabel();
  });

  // New product: the code follows the chosen category (KF-09 → DS-06) until you type your own
  document.addEventListener('change', (e) => {
    const select = e.target.closest('select[data-codes]');
    const code = document.querySelector('input[data-auto-code]');
    if (!select || !code) return;
    const codes = JSON.parse(select.dataset.codes);
    if (!code.value || Object.values(codes).includes(code.value)) code.value = codes[select.value] ?? '';
  });

  // Supplier order: typing an amount or price ticks that row
  document.addEventListener('input', (e) => {
    if (!e.target.closest('form[data-order]')) return;
    const box = e.target.closest('tr')?.querySelector('input[type=checkbox]');
    if (box && e.target !== box && e.target.value.trim()) box.checked = true;   // the box itself can be unticked
  });

  // Supplier order: a mistake is caught before sending, so what was typed is not lost
  document.addEventListener('submit', (e) => {
    const form = e.target.closest?.('form[data-order]');
    if (!form) return;
    const amount = (tr, name) => Number((tr.querySelector(`input[name^="${name}_"]`)?.value ?? '').replace(',', '.')) || 0;
    const rows = [...form.querySelectorAll('tr')].filter((tr) => tr.querySelector('input[type=checkbox]')?.checked);
    const name = (tr) => tr.dataset.find;
    const noQty = rows.find((tr) => amount(tr, 'qty') <= 0);
    const other = Number((form.elements.other?.value ?? '').replace(',', '.')) || 0;
    const problem = rows.length === 0 && !other ? say('Tick what came and write how much. Nothing was saved.')
      : noQty ? `${name(noQty)}: ${say('write how much came. Nothing was saved.')}` : '';
    if (!problem) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    showToast(problem, 'danger');
  }, true);

  // Search ([data-search], one per page): leaves only the rows / tick boxes with the typed words.
  // Letters match without their marks ("sud" finds "Süd", "seker" finds "Şəkər"). A hidden row keeps
  // what was typed or ticked in it. The words stay after a form on the same page is saved.
  const plain = (t) => t.toLowerCase().replace(/ı/g, 'i').replace(/ə/g, 'e').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  let lastSearch = { path: '', text: '' };
  function runSearch(field) {
    const words = plain(field.value).split(/\s+/).filter(Boolean);
    lastSearch = { path: location.pathname, text: field.value };
    const rows = [...document.querySelectorAll('[data-find]')];
    for (const row of rows) row.hidden = !words.every((w) => plain(row.dataset.find).includes(w));
    // a table or category with nothing left in it goes too
    for (const group of document.querySelectorAll('[data-find-group]')) {
      group.hidden = words.length > 0 && !group.querySelector('[data-find]:not([hidden])');
    }
    const none = document.querySelector('[data-search-none]');
    if (none) none.hidden = rows.some((r) => !r.hidden);
  }
  document.addEventListener('input', (e) => { if (e.target.matches('[data-search]')) runSearch(e.target); });
  document.addEventListener('focusin', (e) => { if (e.target.matches('[data-search]')) e.target.select(); });
  // Enter must not send the form around the field; Escape clears and closes it
  document.addEventListener('keydown', (e) => {
    if (!e.target.matches('[data-search]')) return;
    if (e.key === 'Enter') e.preventDefault();
    if (e.key === 'Escape') { e.target.value = ''; runSearch(e.target); e.target.blur(); }
  });
  document.body.addEventListener('htmx:afterSettle', (e) => {
    if (!e.detail.boosted) return;
    const field = document.querySelector('[data-search]');
    if (field && lastSearch.text && lastSearch.path === location.pathname) { field.value = lastSearch.text; runSearch(field); }
    else lastSearch = { path: '', text: '' };
  });

  // ── ERP page swaps (hx-boost) ──
  // A click inside the ERP loads the next page in the background and swaps it in,
  // instead of a full reload. When it is the same page again (a form saved, a
  // period tab), the scroll position stays where it was.
  let fromPath = null;
  document.body.addEventListener('htmx:beforeRequest', (e) => {
    if (e.detail.boosted) fromPath = location.pathname;
  });
  document.body.addEventListener('htmx:beforeSwap', (e) => {
    if (!e.detail.boosted || !fromPath) return;
    // the answer after a redirect: same page → don't jump to the top
    if (new URL(e.detail.xhr.responseURL).pathname === fromPath) e.detail.swapOverride = 'innerHTML show:none';
  });
  document.body.addEventListener('htmx:afterSettle', (e) => {
    if (!e.detail.boosted) return;
    fromPath = null;
    sizeLabel();
    initialToast();
  });
  // boosted forms with data-ask: confirm first (htmx sends them before a normal submit listener runs)
  document.body.addEventListener('htmx:confirm', (e) => {
    const form = e.detail.elt.closest?.('form[data-ask]');
    if (!form) return;
    e.preventDefault();
    if (window.confirm(form.dataset.ask)) e.detail.issueRequest(true);
  });

  // forms with data-ask="Are you sure …?" ask before sending (e.g. remove a cash out or an expense)
  document.addEventListener('submit', (e) => {
    if (e.defaultPrevented) return; // an ERP form already handled by htmx (see htmx:confirm)
    const ask = e.target.closest('form[data-ask]');
    if (ask && !window.confirm(ask.dataset.ask)) e.preventDefault();
  });

  // ── PIN pad: login screen and the "Switch user" sheet ──
  // Works for pads that arrive later (the sheet), so everything looks up the current pad.
  const currentPad = () => document.querySelector('[data-pin]');

  function updatePad(form) {
    const input = form.elements.pin;
    input.value = input.value.replace(/\D/g, '').slice(0, 6);
    const n = input.value.length;
    // show 4 dots, more only once they are typed
    form.querySelectorAll('.p-pin__dots span').forEach((d, i) => {
      d.classList.toggle('is-on', i < n);
      d.classList.toggle('is-extra', i >= 4 && i >= n);
    });
    form.querySelector('[data-pin-ok]').disabled = n < 4;
  }

  document.addEventListener('click', (e) => {
    const keyEl = e.target.closest('[data-pin-key]');
    if (!keyEl) return;
    const form = keyEl.closest('[data-pin]');
    const input = form.elements.pin;
    const key = keyEl.dataset.pinKey;
    if (key === 'clear') input.value = '';
    else if (key === '⌫') input.value = input.value.slice(0, -1);
    else input.value += key;
    updatePad(form);
  });

  // a keyboard also works (digits, Backspace, Enter)
  document.addEventListener('keydown', (e) => {
    const form = currentPad();
    if (!form || e.target.matches('input:not(.p-pin__input), select, textarea')) return;
    const input = form.elements.pin;
    if (/^\d$/.test(e.key)) { input.value += e.key; updatePad(form); e.preventDefault(); }
    else if (e.key === 'Backspace') { input.value = input.value.slice(0, -1); updatePad(form); e.preventDefault(); }
    else if (e.key === 'Enter' && !form.querySelector('[data-pin-ok]').disabled) { form.requestSubmit(); e.preventDefault(); }
  });

  if (currentPad()) updatePad(currentPad());
  document.body.addEventListener('htmx:afterSwap', () => { if (currentPad()) updatePad(currentPad()); });
  // wrong PIN in the sheet → clear it so the next try starts fresh
  document.body.addEventListener('htmx:responseError', () => {
    const form = currentPad();
    if (form) { form.elements.pin.value = ''; updatePad(form); }
  });

  // date under the clock on the login screen: "Wednesday, 18 November"
  const today = document.getElementById('today');
  if (today && !inAz()) today.textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Baku' });
  if (today && inAz()) {   // written out here: not every browser knows the Azerbaijani names
    const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku' }).format(new Date()).split('-').map(Number);
    const month = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avqust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr'][m - 1];
    const weekday = ['bazar', 'bazar ertəsi', 'çərşənbə axşamı', 'çərşənbə', 'cümə axşamı', 'cümə', 'şənbə'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    today.textContent = `${d} ${month}, ${weekday}`;
  }

  // ── cash count on the close-shift screen: live difference ──
  const countForm = document.querySelector('[data-cash-count]');
  if (countForm) {
    const expected = Number(countForm.dataset.expected);
    const field = countForm.elements.counted;
    const out = countForm.querySelector('[data-difference]');
    const show = () => {
      const typed = field.value.trim().replace(',', '.');
      if (!/^\d+(\.\d{0,2})?$/.test(typed)) { out.textContent = '—'; out.className = 't-title2 num'; return; }
      const diff = Math.round(Number(typed) * 100) - expected;
      out.textContent = diff === 0 ? say('Exact') : `${diff > 0 ? '+' : ''}${azn(diff)}`;
      out.className = `t-title2 num ${diff === 0 ? 'p-delta--plus' : 'p-delta--minus'}`;
    };
    field.addEventListener('input', show);
    show();
  }

  // ── lock the POS after some minutes without a touch ──
  const idleSeconds = Number(document.body.dataset.idleLock || 0);
  if (idleSeconds > 0) {
    let timer;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { location.href = '/pos/lock'; }, idleSeconds * 1000);
    };
    ['pointerdown', 'keydown'].forEach((type) => document.addEventListener(type, reset, { passive: true }));
    reset();
  }

  // when the payment sheet loads
  document.body.addEventListener('htmx:afterSwap', (e) => {
    const form = e.detail.target.querySelector?.('form.p-pay');   // the discount window looks the same but has no payment
    if (form) initPay(form);
    const choose = e.detail.target.querySelector?.('[data-choose]');
    if (choose) initChoose(choose);
    const cashOut = e.detail.target.querySelector?.('[data-cash-out]');
    if (cashOut) initCashOut(cashOut);
  });
  // ERP → a closed shift → Forgotten cash out: the same form is already on the page
  const cashOutOnPage = document.querySelector('[data-cash-out]');
  if (cashOutOnPage) initCashOut(cashOutOnPage);

  // "Cash out" window: Salary asks who got it, Supplier asks which one; then the note is optional.
  function initCashOut(form) {
    const note = form.elements.note;
    const update = () => {
      const type = form.elements.category.value;
      let asks = false;
      form.querySelectorAll('[data-for]').forEach((part) => {
        const on = part.dataset.for === type;
        part.hidden = part.disabled = !on;
        if (on) asks = true;
      });
      note.required = !asks;
      form.querySelector('[data-optional]').hidden = !asks;
    };
    form.addEventListener('change', (e) => { if (e.target.name === 'category') update(); });
    update();
  }

  // "Lemonade" window: tap syrups to fill the places, tap a place to empty it.
  function initChoose(form) {
    const max = Number(form.dataset.choose);
    const places = [...form.querySelectorAll('[data-place]')];
    const tiles = [...form.querySelectorAll('[data-pick]')];
    const submit = form.querySelector('[data-submit]');
    const picked = [];   // the tapped tiles, in order
    const update = () => {
      places.forEach((p, i) => {
        p.querySelector('[data-place-name]').textContent = picked[i]?.dataset.name ?? '—';
        p.classList.toggle('is-filled', Boolean(picked[i]));
      });
      tiles.forEach((b) => {
        const n = picked.filter((x) => x === b).length;
        b.setAttribute('aria-pressed', String(n > 0));
        b.querySelector('.p-tile__qty').textContent = `×${n}`;
      });
      const left = max - picked.length;
      form.elements.choices.value = picked.map((b) => b.dataset.pick).join(',');
      submit.disabled = left > 0;
      submit.textContent = left > 0 ? say('Choose {0} more').replace('{0}', left) : say('Add to order');
    };
    form.addEventListener('click', (e) => {
      const tile = e.target.closest('[data-pick]');
      const place = e.target.closest('[data-place]');
      if (tile) {
        if (picked.length === max) picked.pop();   // full: the last one is swapped
        picked.push(tile);
      } else if (place) picked.splice(Number(place.dataset.place), 1);
      else return;
      update();
    });
    update();
  }

  // Payment sheet: Cash / Card / Cash + Card, numpad. (Discount is set before, on the order.)
  //   Cash: the numpad types the cash handed over → change.
  //   Cash + Card: the numpad types the card part → the rest is cash.
  function initPay(form) {
    const fixedTotal = Number(form.dataset.total);
    const f = form.elements;
    const out = form.querySelector('[data-received]');
    const screenLabel = form.querySelector('[data-screen-label]');
    const changeLabel = form.querySelector('[data-change-label]');
    const changeEl = form.querySelector('[data-change]');
    const cashBox = form.querySelector('[data-cash]');
    const quickRow = form.querySelector('[data-quick-row]');
    const submit = form.querySelector('[data-submit]');
    let typed = ''; // amount typed on the numpad, e.g. "20" or "12.5"

    const total = () => fixedTotal;
    const typedQ = () => {
      const n = Number(typed);
      return typed && Number.isFinite(n) ? Math.round(n * 100) : null;
    };
    function update() {
      const t = total();
      const split = f.method.value === 'split';
      cashBox.hidden = f.method.value === 'card';
      quickRow.hidden = split;
      if (split) {
        const card = typedQ() ?? 0;
        screenLabel.textContent = say('Card part');
        out.textContent = azn(card);
        changeLabel.textContent = say('Cash part');
        changeEl.textContent = azn(t - card);
        const ok = card > 0 && card < t;
        changeEl.classList.toggle('is-short', !ok);
        f.card_part.value = typed;
        f.received.value = '';
        submit.disabled = !ok;
      } else {
        const received = typedQ() ?? t;
        screenLabel.textContent = say('Received');
        out.textContent = azn(received);
        changeLabel.textContent = say('Change');
        changeEl.textContent = azn(received - t);
        changeEl.classList.toggle('is-short', received < t);
        f.received.value = typed;
        f.card_part.value = '';
        submit.disabled = f.method.value === 'cash' && received < t;
      }
    }
    const pick = (attr, el) => form.querySelectorAll(`[${attr}]`).forEach((b) => b.setAttribute('aria-selected', String(b === el)));

    form.addEventListener('click', (e) => {
      const m = e.target.closest('[data-method]');
      if (m) { f.method.value = m.dataset.method; pick('data-method', m); typed = ''; update(); }
      const q = e.target.closest('[data-quick]');
      if (q) { typed = ((q.dataset.quick === 'exact' ? total() : Number(q.dataset.quick)) / 100).toFixed(2); update(); }
      const k = e.target.closest('[data-key]');
      if (k) {
        const key = k.dataset.key;
        if (key === '⌫') typed = typed.slice(0, -1);
        else if (key === '.') { if (!typed.includes('.')) typed = (typed || '0') + '.'; }
        else if (!/\.\d\d$/.test(typed) && typed.length < 8) typed = typed === '0' ? key : typed + key;
        update();
      }
    });
    update();
  }
})();
