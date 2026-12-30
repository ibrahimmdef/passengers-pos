// ─────────────────────────────────────────────────────────────
// HELPER FOR WRITING HTML
//
// Screens are written like this:
//     html`<h1>${table.name}</h1>`
//
// Text placed in ${...} is escaped automatically:
// e.g. a "<" in a product name can’t break the page.
//
// In Azerbaijani the text of the screen is translated here (src/lang/index.ts).
// ─────────────────────────────────────────────────────────────

import { language, translate, translatedPieces } from '../lang/index.ts';

/** A piece of HTML that is already safe. */
export class SafeHtml {
  value: string;
  constructor(value: string) {
    this.value = value;
  }
  toString(): string {
    return this.value;
  }
}

/** What can go inside ${...}. false/null/undefined render nothing; a function is called when the page is made. */
export type Content = SafeHtml | string | number | boolean | null | undefined | (() => SafeHtml) | Content[];

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function render(value: Content, isText = false): string {
  if (value == null || value === false) return '';
  if (value instanceof SafeHtml) return value.value;
  if (typeof value === 'function') return value().value;
  if (Array.isArray(value)) return value.map((v) => render(v, isText)).join('');
  return (isText && typeof value === 'string' ? translate(value) : String(value)).replace(/[&<>"']/g, (ch) => ESCAPES[ch] ?? ch);
}

export function html(strings: TemplateStringsArray, ...values: Content[]): SafeHtml {
  if (language() !== 'en') {
    return new SafeHtml(translatedPieces(strings).map((p) => (typeof p === 'string' ? p : render(values[p.value], p.text))).join(''));
  }
  let out = strings[0] ?? '';
  values.forEach((value, i) => {
    out += render(value) + (strings[i + 1] ?? '');
  });
  return new SafeHtml(out);
}
