// ─────────────────────────────────────────────────────────────
// LANGUAGE OF THE SCREENS (ERP → Settings → Language)
//
// Every screen is written in English. When the language is Azerbaijani, the English text is
// looked up in the dictionary (az.ts) while the page is being put together:
//   • text written in a screen:   html`<h2>Low stock</h2>`          → "Low stock"
//   • text with values inside:    html`<p>${n} paid orders</p>`     → "{0} paid orders"
//   • text that comes from code:  errors, "Saved" messages, labels  → translate()
// What people typed (product names, notes) is not in the dictionary, so it stays as it is.
// A text that is missing in the dictionary is simply shown in English; tests/lang.test.ts finds those.
// ─────────────────────────────────────────────────────────────
import { AZ } from './az.ts';

export type Language = 'en' | 'az';
export const LANGUAGES: { id: Language; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'az', label: 'Azərbaycanca' },
];

/** One language for the whole café; set from the settings before each page (routes/guards.ts). */
let current: Language = 'en';
export const language = (): Language => current;
export function setLanguage(lang: string): void {
  current = lang === 'az' ? 'az' : 'en';
}

// ══ Text from code: labels, messages, errors ════════════════

interface Pattern { test: RegExp; order: number[]; to: string; short: boolean }

/** Letters that are not a {0}. Very short patterns ("on {0} {1}") could catch what people typed, so they need a number inside. */
const fixedLetters = (key: string) => key.replace(/\{\d+\}/g, '').replace(/[^\p{L}]/gu, '').length;

// Patterns are kept by their first word, so one text is only compared with a few of them
const byFirstWord = new Map<string, Pattern[]>();
const anyStart: Pattern[] = [];
const firstWord = (text: string) => /^[^\s{]+(?=\s)/.exec(text)?.[0] ?? '';
for (const key of Object.keys(AZ).filter((k) => /\{\d+\}/.test(k) && fixedLetters(k) >= 2).sort((a, b) => fixedLetters(b) - fixedLetters(a))) {
  const order: number[] = [];
  const source = key.split(/(\{\d+\})/).map((part) => {
    const n = /^\{(\d+)\}$/.exec(part);
    if (!n) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    order.push(Number(n[1]));
    return '(.+?)';
  }).join('');
  const pattern = { test: new RegExp(`^${source}$`, 'su'), order, to: AZ[key]!, short: fixedLetters(key) < 4 };
  const word = firstWord(key);
  if (word) byFirstWord.set(word, [...(byFirstWord.get(word) ?? []), pattern]);
  else anyStart.push(pattern);
}

const NUMBER = /^[+−-]?\d[\d.,:]*( ₼|%)?$/;
const known = new Map<string, string>();   // texts already looked up (cleared when it gets big)

function lookUp(text: string, depth: number): string | null {
  const exact = AZ[text];
  if (exact !== undefined) return exact;
  if (depth > 3 || !/\p{L}{2}/u.test(text)) return null;
  for (const p of [...(byFirstWord.get(firstWord(text)) ?? []), ...anyStart]) {
    const m = p.test.exec(text);
    if (!m || (p.short && !m.slice(1).some((v) => NUMBER.test(v)))) continue;
    const values: string[] = [];
    p.order.forEach((n, i) => { values[n] = lookUp(m[i + 1]!, depth + 1) ?? m[i + 1]!; });
    return p.to.replace(/\{(\d+)\}/g, (_, n: string) => values[Number(n)] ?? '');
  }
  // "Lost 2.00 ₼", "12 payments": a word with a number
  const word = /^(.+?) ([+−-]?[\d.,]+ ₼)$/u.exec(text);
  const first = word && AZ[word[1]!];
  if (first) return `${first} ${word[2]}`;
  const counted = /^([+−-]?[\d.,]+) (\p{L}+)$/u.exec(text);
  const last = counted && AZ[counted[2]!];
  if (last) return `${counted[1]} ${last}`;
  // "Cash out · 3 items": the parts one by one
  if (text.includes(' · ')) {
    const parts = text.split(' · ');
    const done = parts.map((part) => lookUp(part, depth + 1));
    if (done.some((d) => d !== null)) return done.map((d, i) => d ?? parts[i]!).join(' · ');
  }
  // "Other, Market, Repairs": a list, when every part is ours
  if (text.includes(', ')) {
    const all = text.split(', ').map((part) => AZ[part]);
    if (all.every((part) => part !== undefined)) return all.join(', ');
  }
  return null;
}

/** A text in the chosen language. Unknown text (a product name, a note) comes back unchanged. */
export function translate(text: string): string {
  if (current === 'en' || !/\p{L}/u.test(text)) return text;
  const hit = known.get(text);
  if (hit !== undefined) return hit;
  const body = text.trim();
  const found = lookUp(body, 0);
  const out = found === null ? text : text.replace(body, () => found);
  if (known.size > 5000) known.clear();
  known.set(text, out);
  return out;
}

// ══ Dates ═══════════════════════════════════════════════════

const AZ_MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avqust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr'];
const AZ_MONTHS_SHORT = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avq', 'sen', 'okt', 'noy', 'dek'];
const AZ_DAYS = ['bazar', 'bazar ertəsi', 'çərşənbə axşamı', 'çərşənbə', 'cümə axşamı', 'cümə', 'şənbə'];
const AZ_DAYS_SHORT = ['B.', 'B.e.', 'Ç.a.', 'Ç.', 'C.a.', 'C.', 'Ş.'];

/** '2026-11-18' → "Wed 18 Nov" / "Ç. 18 noy"; options as in toLocaleDateString. */
export function dateText(date: string, o: { weekday?: 'short' | 'long'; month: 'short' | 'long'; year?: 'numeric' }): string {
  const d = new Date(`${date.slice(0, 10)}T12:00:00Z`);
  if (current === 'en') return d.toLocaleDateString('en-GB', { ...o, day: 'numeric', timeZone: 'UTC' });
  const text = `${d.getUTCDate()} ${(o.month === 'long' ? AZ_MONTHS : AZ_MONTHS_SHORT)[d.getUTCMonth()]}${o.year ? ` ${d.getUTCFullYear()}` : ''}`;
  if (o.weekday === 'long') return `${text}, ${AZ_DAYS[d.getUTCDay()]}`;
  return o.weekday ? `${AZ_DAYS_SHORT[d.getUTCDay()]} ${text}` : text;
}

// ══ Text written in a screen (html`...`) ════════════════════

/** A piece of a translated screen: fixed HTML, or the value number `value` (translated too when it is text). */
export type Piece = string | { value: number; text: boolean };

const TEXT_ATTRIBUTES = /\b(title|placeholder|aria-label|data-ask)="([^"]*)"/g;
const MARK = /\u0001(\d+)\u0002/;
const marks = (s: string) => s.split(/(\u0001\d+\u0002)/).filter(Boolean);
const decode = (s: string) => s.replaceAll('&amp;', '&');
const encode = (s: string) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

/** "  3 paid orders " with values → its dictionary key "{0} paid orders"; null = nothing to translate */
export function keyOf(raw: string): { key: string; values: number[] } | null {
  const values: number[] = [];
  const key = decode(marks(raw).map((part) => {
    const m = MARK.exec(part);
    if (!m) return part;
    values.push(Number(m[1]));
    return `{${values.length - 1}}`;
  }).join('')).replace(/\s+/g, ' ').trim();
  return /\p{L}{2}/u.test(key.replace(/\{\d+\}/g, '').replace(/<\/?(strong|b|em)>/g, '')) ? { key, values } : null;
}

/** Splits a screen into markup and text; `onText` gets every piece of text a person reads. */
export function walk(strings: readonly string[], onText: (raw: string) => Piece[], onMarkup: (raw: string) => Piece[]): Piece[] {
  const all = strings.map((s, i) => (i < strings.length - 1 ? `${s}\u0001${i}\u0002` : s)).join('');
  // a small piece that belongs inside a tag: html`data-theme="${theme}"`, html`selected`
  if (!all.includes('<') && (/^\s*[a-z-]+="/.test(all) || /^\s*(selected|checked|disabled|hidden|open|required|autofocus|multiple)\s*$/.test(all))) return onMarkup(all);
  const out: Piece[] = [];
  let rest = all;
  while (rest) {
    // <strong>, <b> and <em> without attributes stay inside the sentence
    const text = /^(?:[^<]|<\/?(?:strong|b|em)>|<(?![a-zA-Z/!]))+/.exec(rest)?.[0];
    if (text) { out.push(...onText(text)); rest = rest.slice(text.length); continue; }
    // paper previews, typed text, scripts and styles are left alone
    const block = /^<(script|style|textarea|pre|svg)\b[\s\S]*?<\/\1>/.exec(rest)?.[0];
    const tag = block ?? /^<!--[\s\S]*?-->|^<(?:"[^"]*"|'[^']*'|[^>"'])*>/.exec(rest)?.[0] ?? rest;
    if (block) {
      const inside = tag.indexOf('>') + 1;
      out.push(...onMarkup(tag.slice(0, inside)), ...marks(tag.slice(inside)).map((p) => { const m = MARK.exec(p); return m ? { value: Number(m[1]), text: false } : p; }));
    } else out.push(...onMarkup(tag));
    rest = rest.slice(tag.length);
  }
  return out;
}

const asIs = (raw: string, text: boolean): Piece[] => marks(raw).map((p) => { const m = MARK.exec(p); return m ? { value: Number(m[1]), text } : p; });

function textPieces(raw: string): Piece[] {
  const k = keyOf(raw);
  const to = k && AZ[k.key];
  if (!k || to === undefined || to === null) return asIs(raw, true);
  const [, before, after] = /^(\s*)[\s\S]*?(\s*)$/.exec(raw)!;
  return [before!, ...to.split(/(\{\d+\})/).filter(Boolean).map((part): Piece => {
    const n = /^\{(\d+)\}$/.exec(part);
    return n ? { value: k.values[Number(n[1])]!, text: true } : encode(part);
  }), after!];
}

function markupPieces(raw: string): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const m of raw.matchAll(TEXT_ATTRIBUTES)) {
    out.push(...asIs(raw.slice(at, m.index), false), `${m[1]}="`, ...textPieces(m[2]!), '"');
    at = m.index + m[0].length;
  }
  return [...out, ...asIs(raw.slice(at), false)];
}

const screens = new WeakMap<readonly string[], Piece[]>();   // each html`...` is worked out once

export function translatedPieces(strings: readonly string[]): Piece[] {
  let pieces = screens.get(strings);
  if (!pieces) screens.set(strings, pieces = walk(strings, textPieces, markupPieces));
  return pieces;
}
