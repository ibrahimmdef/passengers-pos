// ─────────────────────────────────────────────────────────────
// HTML YAZMAQ ÜÇÜN KÖMƏKÇİ
//
// Ekranlar belə yazılır:
//     html`<h1>${table.name}</h1>`
//
// ${...} içinə qoyulan mətn avtomatik "təhlükəsiz" edilir:
// məsələn məhsul adında "<" olsa, səhifəni sındırmır.
// ─────────────────────────────────────────────────────────────

/** Artıq təhlükəsiz olan HTML parçası. */
export class SafeHtml {
  value: string;
  constructor(value: string) {
    this.value = value;
  }
  toString(): string {
    return this.value;
  }
}

/** ${...} içinə qoyula bilən şeylər. false/null/undefined heç nə göstərmir. */
export type Content = SafeHtml | string | number | boolean | null | undefined | Content[];

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function render(value: Content): string {
  if (value == null || value === false) return '';
  if (value instanceof SafeHtml) return value.value;
  if (Array.isArray(value)) return value.map(render).join('');
  return String(value).replace(/[&<>"']/g, (ch) => ESCAPES[ch] ?? ch);
}

export function html(strings: TemplateStringsArray, ...values: Content[]): SafeHtml {
  let out = strings[0] ?? '';
  values.forEach((value, i) => {
    out += render(value) + (strings[i + 1] ?? '');
  });
  return new SafeHtml(out);
}
