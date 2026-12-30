// ─────────────────────────────────────────────────────────────
// TESTS: Azerbaijani screens     npm test
//   The first two read our source files: a new English text without a translation fails here by name.
// ─────────────────────────────────────────────────────────────
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Fastify from 'fastify';
import formbody from '@fastify/formbody';
import { sourceFiles, textsIn } from './texts.ts';
import { AZ } from '../src/lang/az.ts';
import { dateText, keyOf, setLanguage, translate, walk } from '../src/lang/index.ts';
import { html } from '../src/screens/html.ts';
import { openDb } from '../src/database/db.ts';
import * as auth from '../src/logic/auth.ts';
import * as shifts from '../src/logic/shifts.ts';
import { getSettings } from '../src/logic/settings.ts';
import { shiftReportTicket } from '../src/logic/tickets.ts';
import { installGuards } from '../src/routes/guards.ts';
import authRoutes from '../src/routes/auth.ts';
import adminRoutes from '../src/routes/admin.ts';
import posRoutes from '../src/routes/pos.ts';

const src = resolve(import.meta.dirname, '../src');
const texts = sourceFiles(src).filter((f) => !f.startsWith(join(src, 'lang'))).flatMap(textsIn);
afterEach(() => setLanguage('en'));

test('every text written in a screen has a translation', () => {
  const missing = new Set<string>();
  let found = 0;
  for (const t of texts.filter((x) => x.html)) {
    const look = (raw: string) => {
      const k = keyOf(raw);
      if (k) found++;
      if (k && !(k.key in AZ)) missing.add(`${t.file.slice(src.length + 1)}:${t.line}  ${k.key}`);
      return [];
    };
    walk(t.parts, look, (tag) => { for (const m of tag.matchAll(/\b(?:title|placeholder|aria-label|data-ask)="([^"]*)"/g)) look(m[1]!); return []; });
  }
  assert.ok(found > 500, 'the screens were read');
  assert.deepEqual([...missing], [], 'add these to src/lang/az.ts');
});

test('every error message has a translation', () => {
  setLanguage('az');
  const errors = texts.filter((t) => /new UserError\((?:[^'"`]*\? )?$/.test(t.before));
  assert.ok(errors.length > 150, 'the errors were read');
  const missing = errors.map((t) => t.parts.join('5')).filter((text) => translate(text) === text);
  assert.deepEqual(missing, [], 'add these to src/lang/az.ts');
});

test('translations keep the same values, and the browser file has its own words', () => {
  const values = (s: string) => [...new Set(s.match(/\{\d+\}/g) ?? [])].sort().join();
  const wrong = Object.entries(AZ).filter(([en, az]) => !az.trim() || (values(en) !== values(az) && !en.startsWith('{0} {1} below zero'))).map(([en]) => en);
  assert.deepEqual(wrong, []);
  const js = readFileSync(resolve(src, '../public/js/pos.js'), 'utf8');
  for (const [, text] of js.matchAll(/say\('([^']+)'\)/g)) assert.ok(js.includes(`'${text}': '`), `pos.js: ${text}`);
});

test('what people typed stays as it is; values inside a text are kept', () => {
  setLanguage('az');
  for (const typed of ['Latte M', 'Fine Cup kohne borc', 'Cup of tea', 'aldi qacdi', 'Raf: Vanilla', 'Milk 5 L']) assert.equal(translate(typed), typed);
  assert.equal(translate('Cash out 5.00 ₼ removed · Fine Cup'), '5.00 ₼ məxaric silindi · Fine Cup');
  assert.equal(translate('12 orders · avg 6.10 ₼'), '12 sifariş · orta çek 6.10 ₼');
  assert.equal(translate('Table 5'), 'Masa 5');
  assert.equal(translate('Extra'), 'Əlavə');
  assert.equal(translate('Extra 3.50 ₼'), 'Artıq 3.50 ₼');
  const page = html`<button name="Cash" value="${'Cash'}" title="Lock">${'Cash'}</button><textarea>${'Cash'}</textarea><p>${'<b>'} &amp; ${3}</p>`;
  assert.equal(page.value, '<button name="Cash" value="Cash" title="Kilidlə">Nağd</button><textarea>Cash</textarea><p>&lt;b&gt; &amp; 3</p>');
  assert.equal(dateText('2026-12-29', { weekday: 'long', month: 'long' }), '29 dekabr, çərşənbə axşamı');
  setLanguage('en');
  assert.equal(translate('Lock'), 'Lock');
  assert.equal(dateText('2026-12-29', { weekday: 'short', month: 'short' }), 'Tue 29 Dec');
});

test('the language is switched in ERP → Settings, for the POS, the ERP and reports on paper', async () => {
  const db = openDb(':memory:');
  const admin = auth.setupFirstAdmin(db, 'Aysel', '1234');
  const shift = shifts.openShift(db, admin, 2000);
  const app = Fastify();
  await app.register(formbody);
  installGuards(app, db);
  await app.register(authRoutes, { db });
  await app.register(posRoutes, { db });
  await app.register(adminRoutes, { db });
  const cookie = `pos_session=${auth.login(db, admin, '1234')}`;
  const get = async (url: string) => (await app.inject({ url, headers: { cookie } })).body;
  const choose = (language: string) => app.inject({ method: 'POST', url: '/admin/settings/language', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: `language=${language}` });

  assert.match(await get('/pos'), /<html lang="en"[\s\S]*Close shift/);
  await choose('az');
  assert.equal(getSettings(db).language, 'az');
  assert.match(await get('/pos'), /<html lang="az"[\s\S]*Smenanı bağla/);
  assert.match(await get('/admin/month'), /Xalis mənfəət/);
  const paper = JSON.stringify(shiftReportTicket('X', shifts.shiftSummary(db, shift.id), 48));
  assert.match(paper, /X HESABATI/);
  assert.match(paper, /OLMALI NAĞD +20\.00/);
  await choose('de');                                     // unknown: refused, nothing changes
  assert.equal(getSettings(db).language, 'az');
  await choose('en');
  assert.match(await get('/pos'), /Close shift/);
  await app.close();
});
