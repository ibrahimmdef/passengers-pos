// ─────────────────────────────────────────────────────────────
// Reads our source files and collects every text in them, for the language test (lang.test.ts):
// html`...` screens, other `...${}...` texts and plain '...' texts.
// ─────────────────────────────────────────────────────────────
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export interface Text {
  file: string;
  line: number;
  /** what stands right before the text: "html", "UserError(", "return " … */
  before: string;
  /** the fixed parts; more than one = there are ${values} between them */
  parts: string[];
  html: boolean;
}

export function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? sourceFiles(join(dir, f.name)) : f.name.endsWith('.ts') ? [join(dir, f.name)] : []));
}

const unescape = (s: string) => s.replace(/\\(u\{?([0-9a-fA-F]{4,6})\}?|[\s\S])/g, (_, c: string, hex?: string) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : c === 'n' ? '\n' : c === 't' ? '\t' : c));

export function textsIn(file: string): Text[] {
  const src = readFileSync(file, 'utf8');
  const out: Text[] = [];
  let i = 0;
  const add = (start: number, parts: string[]) => {
    const before = src.slice(Math.max(0, start - 60), start);
    out.push({ file, line: src.slice(0, start).split('\n').length, before, parts: parts.map(unescape), html: /\bhtml$/.test(before) });
  };
  /** Reads code until the closing "}" of a ${...} (or the end of the file) */
  const code = (inTemplate: boolean): void => {
    let depth = 0;
    while (i < src.length) {
      const ch = src[i]!;
      if (ch === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (ch === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i) + 2; continue; }
      if (ch === "'" || ch === '"') {
        const start = i++;
        while (src[i] !== ch) i += src[i] === '\\' ? 2 : 1;
        add(start, [src.slice(start + 1, i++)]);
        continue;
      }
      if (ch === '`') { template(); continue; }
      // a /regular expression/ (after an operator, never after a value)
      if (ch === '/' && /[(,=:[!&|?{};]\s*$|=>\s*$|return\s*$/.test(src.slice(Math.max(0, i - 12), i))) {
        let set = false;
        for (i++; src[i] !== '/' || set; i++) { if (src[i] === '\\') i++; else if (src[i] === '[') set = true; else if (src[i] === ']') set = false; }
        i++;
        continue;
      }
      if (ch === '{') depth++;
      if (ch === '}') { if (inTemplate && depth === 0) { i++; return; } depth--; }
      i++;
    }
  };
  const template = (): void => {
    const start = i++;
    const parts: string[] = [];
    let from = i;
    while (src[i] !== '`') {
      if (src[i] === '\\') i += 2;
      else if (src[i] === '$' && src[i + 1] === '{') { parts.push(src.slice(from, i)); i += 2; code(true); from = i; }
      else i++;
    }
    parts.push(src.slice(from, i++));
    add(start, parts);
  };
  code(false);
  return out;
}
