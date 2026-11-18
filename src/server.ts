// ─────────────────────────────────────────────────────────────
// PROQRAMIN BAŞLANĞICI
//
// "npm run dev" və ya "npm start" bu faylı işə salır:
//   1. bazanı açır
//   2. CSS/JS/şrift fayllarını verir
//   3. kassa və hesabat ünvanlarını qoşur
//   4. http://localhost:8000 ünvanında gözləyir
// ─────────────────────────────────────────────────────────────
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import formbody from '@fastify/formbody';
import { resolve } from 'node:path';
import { openDb } from './database/db.ts';
import { UserError } from './logic/orders.ts';
import kassaRoutes from './routes/kassa.ts';
import reportRoutes from './routes/reports.ts';

const projectRoot = resolve(import.meta.dirname, '..');
const db = openDb();
const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'warn' } });

// ── fayllar: public/ və internetsiz işləməsi üçün node_modules-dan htmx və şrift ──
await app.register(formbody);
await app.register(fastifyStatic, { root: resolve(projectRoot, 'public'), prefix: '/' });
await app.register(fastifyStatic, {
  root: resolve(projectRoot, 'node_modules/htmx.org/dist'), prefix: '/vendor/htmx/', decorateReply: false,
});
await app.register(fastifyStatic, {
  root: resolve(projectRoot, 'node_modules/@fontsource-variable/inter'), prefix: '/vendor/inter/', decorateReply: false,
});

// ── səhvlər: kassirə aid səhv → mətn kimi (qırmızı bildiriş), qalanı → ümumi mesaj ──
app.setErrorHandler((err, req, reply) => {
  if (err instanceof UserError) {
    return reply.code(422).type('text/plain; charset=utf-8').send(err.message);
  }
  req.log.error(err);
  reply.code(500).type('text/plain; charset=utf-8').send('Something went wrong. Try again.');
});

// ── ünvanlar ──
app.get('/', (req, reply) => reply.redirect('/kassa'));
await app.register(kassaRoutes, { db });
await app.register(reportRoutes, { db });

// ── başla ──
const port = Number(process.env.PORT ?? 8000);
// yalnız bu kompüterdən açılır; başqa cihaz (planşet) qoşulacaqsa .env-də HOST=0.0.0.0
await app.listen({ port, host: process.env.HOST ?? '127.0.0.1' });
console.log(`Passengers POS: http://localhost:${port}/kassa`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await app.close();
    db.close();
    process.exit(0);
  });
}
