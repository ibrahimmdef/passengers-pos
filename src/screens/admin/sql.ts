// ─────────────────────────────────────────────────────────────
// ERP SCREEN: SQL   /admin/sql?q=SELECT…
//   A box to type a SELECT, the answer as a table (and as a CSV file for Excel),
//   ready-made examples, and the list of tables with their columns.
//   Read only: nothing can be changed from here.
// ─────────────────────────────────────────────────────────────
import { html, type SafeHtml } from '../html.ts';
import { adminPage, emptyState, type Flash } from './layout.ts';
import { EXAMPLES, MAX_ROWS, type QueryResult } from '../../logic/sql.ts';

interface SqlData {
  q: string;
  result: QueryResult | null;
  error: string | null;
  tables: { name: string; columns: string[] }[];
}

const cell = (v: unknown) => (v === null ? html`<span class="t-secondary">NULL</span>` : String(v));

export function sqlScreen({ q, result, error, tables }: SqlData, flash: Flash | null = null): SafeHtml {
  return adminPage({
    title: 'SQL',
    section: 'sql',
    subtitle: 'Ask the database anything with SELECT. Read only — nothing can be changed from here. Money is in qəpik: 580 = 5.80 manat (divide by 100.0).',
    flash,
    body: html`
    <div style="display:grid;grid-template-columns:minmax(0,1fr) 260px;gap:var(--s4);align-items:start">
      <div style="display:grid;gap:var(--s3);min-width:0">
        <form class="p-form" method="get" action="/admin/sql" style="max-width:none">
          <textarea class="p-input p-textarea num" name="q" rows="7" spellcheck="false" placeholder="SELECT * FROM products LIMIT 20" aria-label="SQL query" style="font-family:var(--font-mono)">${q}</textarea>
          <div class="p-inline" style="justify-content:space-between;flex-wrap:wrap">
            <div class="p-inline" style="flex-wrap:wrap">
              ${EXAMPLES.map((e) => html`<a class="p-btn p-btn--plain p-btn--sm" href="/admin/sql?q=${encodeURIComponent(e.sql)}">${e.label}</a>`)}
            </div>
            <button class="p-btn p-btn--filled">Run</button>
          </div>
        </form>

        ${error ? html`<div class="p-notice">${error}</div>` : ''}
        ${result ? html`
        <div class="p-inline" style="justify-content:space-between">
          <span class="t-footnote t-secondary">${result.rows.length} ${result.rows.length === 1 ? 'row' : 'rows'}${result.cut ? ` (only the first ${MAX_ROWS})` : ''} · ${result.ms} ms</span>
          ${result.rows.length ? html`<a class="p-btn p-btn--tinted p-btn--sm" href="/admin/sql.csv?q=${encodeURIComponent(q)}" hx-boost="false" download>Download CSV</a>` : ''}
        </div>
        ${result.rows.length === 0 ? emptyState('No rows', 'The query ran, but nothing matched.') : html`
        <div class="p-table-wrap">
          <table class="p-table p-table--compact">
            <thead><tr>${result.columns.map((c) => html`<th>${c}</th>`)}</tr></thead>
            <tbody>
              ${result.rows.map((r) => html`<tr>${r.map((v) => html`<td class="${typeof v === 'number' ? 'r num' : ''}">${cell(v)}</td>`)}</tr>`)}
            </tbody>
          </table>
        </div>`}` : ''}
      </div>

      <div class="p-table-wrap" style="padding:var(--s3);max-height:70vh;overflow-y:auto">
        <span class="t-headline">Tables</span>
        ${tables.map((t) => html`
        <details style="margin-top:var(--s2)">
          <summary><a class="p-link" href="/admin/sql?q=${encodeURIComponent(`SELECT ${t.name === 'users' ? t.columns.join(', ') : '*'} FROM ${t.name} LIMIT 100`)}">${t.name}</a></summary>
          <div class="t-footnote t-secondary" style="padding-left:var(--s3)">${t.columns.join(', ')}</div>
        </details>`)}
      </div>
    </div>`,
  });
}
