// ─────────────────────────────────────────────────────────────
// ERP SCREEN: CASH & BANK   /admin/cash?month=2026-11
//   • Top: cash now, bank now, both together.
//   • Count: type what is really in the cash (or the bank) → the screen shows the
//     difference against the books and possible mistakes of the same amount
//     ("Expense 45.00 ₼ is booked as cash — was it paid by bank?") with a link to fix it.
//     "Write the difference down" makes the balance match what you counted.
//   • Move money: cash → bank / bank → cash; the owner took money out or put money in.
//   • The month: money in and out of each account, line by line, and the manual moves (with Remove).
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, statCard, emptyState, type Flash } from './layout.ts';
import { monthName, monthSwitcher } from './month.ts';
import { azn } from '../../logic/money.ts';
import { ACCOUNT_LABEL, type Account, type Flow, type Hint, type MoneyMove } from '../../logic/cashbank.ts';

export interface CountCheck {
  account: Account;
  actual: number;
  date: string;
  expected: number;
  diff: number;
  hints: Hint[];
}

interface CashData {
  month: string;
  previousMonth: string;
  nextMonth: string;
  isCurrentMonth: boolean;
  today: string;
  cashNow: number;
  bankNow: number;
  cashFlows: Flow[];
  bankFlows: Flow[];
  /** Balances at the start (day before the 1st) and end of the month (or today) */
  cashStart: number;
  bankStart: number;
  cashEnd: number;
  bankEnd: number;
  moves: MoneyMove[];
  check: CountCheck | null;
}

const KIND_LABEL: Record<MoneyMove['kind'], string> = { count: 'Count', transfer: 'Transfer', owner: 'Owner', refund: 'Refund' };
const signed = (q: number) => (q > 0 ? `+${azn(q)}` : q < 0 ? `−${azn(-q)}` : azn(0));
const tone = (q: number) => (q < 0 ? 'p-delta--minus' : q > 0 ? 'p-delta--plus' : '');

export function cashScreen(d: CashData, flash: Flash | null): SafeHtml {
  return adminPage({
    title: 'Cash & bank',
    section: 'cash',
    subtitle: 'How much money we have, and where',
    actions: monthSwitcher('/admin/cash', d),
    flash,
    body: html`
    <div class="p-stats">
      ${statCard('Cash now', azn(d.cashNow), 'Drawer + safe')}
      ${statCard('Bank now', azn(d.bankNow), 'Card sales − bank payments')}
      ${statCard('Together', azn(d.cashNow + d.bankNow))}
    </div>

    <section class="p-section">
      <h2>Count</h2>
      <p class="t-footnote t-secondary">Count the real money (or look at the bank app) and type it here. Nothing is written until you press “Write the difference down”.</p>
      <form class="p-inline" method="get" action="/admin/cash" style="flex-wrap:wrap">
        <input type="hidden" name="month" value="${d.month}">
        ${accountChoice('check', d.check?.account ?? 'cash')}
        <input class="p-input num" name="actual" inputmode="decimal" placeholder="Counted, e.g. 1250.00" required aria-label="Counted amount" style="max-width:200px" value="${d.check ? (d.check.actual / 100).toFixed(2) : ''}">
        <input class="p-input num" type="date" name="date" value="${d.check?.date ?? d.today}" max="${d.today}" aria-label="Day" style="width:auto">
        <button class="p-btn p-btn--tinted">Check</button>
      </form>
      ${d.check ? countResult(d.check) : ''}
    </section>

    <section class="p-section">
      <h2>Move money</h2>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:var(--s3);align-items:start">
        <form class="p-form" method="post" action="/admin/cash/transfer">
          <span class="t-headline">Cash ↔ bank</span>
          <div class="p-choices" role="radiogroup" aria-label="Direction">
            <label class="p-choice"><input type="radio" name="from" value="cash" checked><span>Cash → bank</span></label>
            <label class="p-choice"><input type="radio" name="from" value="bank"><span>Bank → cash</span></label>
          </div>
          ${amountDateNote(d.today, 'e.g. Put into the bank')}
          <div class="p-form__actions"><button class="p-btn p-btn--filled">Move</button></div>
        </form>
        <form class="p-form" method="post" action="/admin/cash/owner">
          <span class="t-headline">Owner</span>
          <div class="p-choices" role="radiogroup" aria-label="Took or put">
            <label class="p-choice"><input type="radio" name="direction" value="out" checked><span>Took out</span></label>
            <label class="p-choice"><input type="radio" name="direction" value="in"><span>Put in</span></label>
          </div>
          ${accountChoice('account', 'cash')}
          ${amountDateNote(d.today, 'e.g. For the new grinder')}
          <div class="p-form__actions"><button class="p-btn p-btn--filled">Save</button></div>
        </form>
      </div>
      <p class="t-footnote t-secondary">Owner money is not an expense: profit does not change, only how much money is left.</p>
    </section>

    <section class="p-section">
      <h2>${monthName(d.month)}</h2>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:var(--s3);align-items:start">
        ${flowTable('Cash', d.cashStart, d.cashFlows, d.cashEnd, d.isCurrentMonth)}
        ${flowTable('Bank', d.bankStart, d.bankFlows, d.bankEnd, d.isCurrentMonth)}
      </div>
    </section>

    <section class="p-section">
      <h2>Counts, transfers, owner, refunds · ${monthName(d.month)}</h2>
      ${d.moves.length === 0 ? emptyState('Nothing this month', 'Counts, transfers and owner money will be listed here.') : html`
      <div class="p-table-wrap">
        <table class="p-table p-table--compact">
          <thead><tr><th>Date</th><th>Kind</th><th>Account</th><th>Note</th><th class="r">Amount</th><th></th></tr></thead>
          <tbody>
            ${d.moves.map((m) => html`
            <tr>
              <td class="num p-nowrap">${m.date.slice(8, 10)}.${m.date.slice(5, 7)}</td>
              <td><span class="p-badge">${KIND_LABEL[m.kind]}</span></td>
              <td>${ACCOUNT_LABEL[m.account]}</td>
              <td>${m.order_id ? html`<a class="p-link" href="/admin/orders/${m.order_id}">Order</a>${m.note ? ' · ' : ''}` : ''}${m.note}
                <div class="t-footnote t-secondary">by ${m.user_name ?? '—'}</div></td>
              <td class="r num t-headline ${tone(m.amount)}">${signed(m.amount)}</td>
              <td class="r">${m.kind === 'refund' ? '' : html`
                <form method="post" action="/admin/cash/${m.id}/remove" data-ask="Remove this ${KIND_LABEL[m.kind].toLowerCase()}?${m.kind === 'transfer' ? ' Both sides of the transfer go.' : ''}">
                  <button class="p-btn p-btn--plain p-btn--sm p-btn--danger-text">Remove</button>
                </form>`}</td>
            </tr>`)}
          </tbody>
        </table>
      </div>`}
    </section>`,
  });
}

function accountChoice(name: string, chosen: Account): SafeHtml {
  return html`
  <div class="p-choices" role="radiogroup" aria-label="Account">
    ${(['cash', 'bank'] as const).map((a) => html`
    <label class="p-choice"><input type="radio" name="${name}" value="${a}" ${a === chosen ? 'checked' : ''}><span>${ACCOUNT_LABEL[a]}</span></label>`)}
  </div>`;
}

function amountDateNote(today: string, notePlaceholder: string): SafeHtml {
  return html`
  <div class="p-inline" style="flex-wrap:wrap">
    <input class="p-input num" name="amount" inputmode="decimal" placeholder="0.00" required aria-label="Amount" style="max-width:140px">
    <input class="p-input num" type="date" name="date" value="${today}" max="${today}" required aria-label="Date" style="width:auto">
  </div>
  <input class="p-input" name="note" placeholder="${notePlaceholder}" maxlength="160" aria-label="Note">`;
}

function countResult(c: CountCheck): SafeHtml {
  if (c.diff === 0) {
    return html`<p class="t-headline p-delta--plus">${ACCOUNT_LABEL[c.account]} matches the books: ${azn(c.expected)}.</p>`;
  }
  return html`
  <div class="p-notice" style="max-width:720px;display:grid;gap:var(--s3)">
    <p class="t-headline">${ACCOUNT_LABEL[c.account]} on ${c.date}: counted ${azn(c.actual)}, books say ${azn(c.expected)} →
      <span class="num ${tone(c.diff)}">${signed(c.diff)}</span> ${c.diff > 0 ? 'more' : 'less'}</p>
    ${c.hints.length ? html`
    <p class="t-subhead">Maybe one of these was booked on the wrong side:</p>
    <ul>
      ${c.hints.map((h) => html`<li><a class="p-link" href="${h.href}">${h.text}</a></li>`)}
    </ul>
    <p class="t-footnote t-secondary">Fix it there (Paid: cash ↔ bank, or Fix payment on the order), then check again.</p>` : ''}
    <form method="post" action="/admin/cash/count" data-ask="Write ${signed(c.diff)} down as a count difference?">
      <input type="hidden" name="account" value="${c.account}">
      <input type="hidden" name="actual" value="${(c.actual / 100).toFixed(2)}">
      <input type="hidden" name="date" value="${c.date}">
      <button class="p-btn p-btn--filled">Write the difference down</button>
    </form>
  </div>`;
}

function flowTable(name: string, start: number, flows: Flow[], end: number, isCurrentMonth: boolean): SafeHtml {
  return html`
  <div class="p-table-wrap">
    <table class="p-table p-table--compact">
      <thead><tr><th>${name}</th><th class="r"></th></tr></thead>
      <tbody>
        <tr><td class="t-secondary">At start of month</td><td class="r num t-secondary">${azn(start)}</td></tr>
        ${flows.map((f) => html`<tr><td>${f.label}</td><td class="r num ${tone(f.amount)}">${signed(f.amount)}</td></tr>`)}
        <tr class="p-table__total"><td>${isCurrentMonth ? 'Now' : 'At end of month'}</td><td class="r num">${azn(end)}</td></tr>
      </tbody>
    </table>
  </div>`;
}
