// ─────────────────────────────────────────────────────────────
// BROWSER SIDE OF THE POS
//   • clock • toasts (green / red) • "Cancel order" confirmation
//   • payment sheet: Cash/Card, numpad, change calculation
// Browsers can’t run TypeScript directly, so this file is JS.
// ─────────────────────────────────────────────────────────────
(() => {
  // same as azn() in src/logic/money.ts: 1840 → "18.40 ₼"
  const azn = (q) => {
    const [int, frac] = (Math.abs(q) / 100).toFixed(2).split('.');
    return `${q < 0 ? '−' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac} ₼`;
  };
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
  const initial = document.getElementById('initial-toast');
  if (initial) {
    showToast(initial.content.textContent.trim(), initial.dataset.tone || 'ready');
    history.replaceState(null, '', location.pathname); // don't repeat the toast on refresh
  }

  const OFFLINE = 'Can’t reach the POS server. Check that it is running.';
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

  // when the payment sheet loads
  document.body.addEventListener('htmx:afterSwap', (e) => {
    const form = e.detail.target.querySelector?.('.p-pay');
    if (form) initPay(form);
  });

  function initPay(form) {
    const total = Number(form.dataset.total);
    const methodInput = form.elements.method;
    const receivedInput = form.elements.received;
    const out = form.querySelector('[data-received]');
    const changeEl = form.querySelector('[data-change]');
    const cashBox = form.querySelector('[data-cash]');
    const submit = form.querySelector('[data-submit]');
    let typed = ''; // amount typed by the cashier, e.g. "20" or "12.5"

    const receivedQ = () => {
      if (!typed) return total;
      const n = Number(typed);
      return Number.isFinite(n) ? Math.round(n * 100) : 0;
    };
    function update() {
      const change = receivedQ() - total;
      out.textContent = azn(receivedQ());
      changeEl.textContent = azn(change);
      changeEl.classList.toggle('is-short', change < 0);
      receivedInput.value = typed;
      submit.disabled = methodInput.value === 'cash' && change < 0;
    }

    form.addEventListener('click', (e) => {
      const m = e.target.closest('[data-method]');
      if (m) {
        methodInput.value = m.dataset.method;
        form.querySelectorAll('[data-method]').forEach((b) => b.setAttribute('aria-selected', String(b === m)));
        cashBox.hidden = m.dataset.method !== 'cash';
        update();
      }
      const q = e.target.closest('[data-quick]');
      if (q) { typed = (Number(q.dataset.quick) / 100).toFixed(2); update(); }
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
