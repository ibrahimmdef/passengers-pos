// ─────────────────────────────────────────────────────────────
// APP ENTRY POINT
//
// "npm run dev" or "npm start" runs this file:
//   1. opens the database
//   2. serves CSS/JS/font files
//   3. checks who is logged in, mounts login/shift, POS (/pos) and ERP (/admin) routes
//   4. listens on http://localhost:8000
//   5. sends queued print jobs to the printer every second
// ─────────────────────────────────────────────────────────────
import Fastify, { type FastifyReply } from 'fastify';
import fastifyStatic from '@fastify/static';
import formbody from '@fastify/formbody';
import { resolve } from 'node:path';
import { openDb } from './database/db.ts';
import { UserError } from './logic/errors.ts';
import { installGuards } from './routes/guards.ts';
import authRoutes from './routes/auth.ts';
import posRoutes from './routes/pos.ts';
import adminRoutes from './routes/admin.ts';
import { processQueue } from './logic/printing.ts';
import { closeOverdueShift } from './logic/shifts.ts';
import { translate } from './lang/index.ts';
import { errorScreen } from './screens/error.ts';

const projectRoot = resolve(import.meta.dirname, '..');
const db = openDb();
const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'warn' } });

// ── static files: public/, plus htmx and the font from node_modules so it works offline ──
await app.register(formbody);
await app.register(fastifyStatic, { root: resolve(projectRoot, 'public'), prefix: '/' });
await app.register(fastifyStatic, {
  root: resolve(projectRoot, 'node_modules/htmx.org/dist'), prefix: '/vendor/htmx/', decorateReply: false,
});
await app.register(fastifyStatic, {
  root: resolve(projectRoot, 'node_modules/@fontsource-variable/inter'), prefix: '/vendor/inter/', decorateReply: false,
});

// ── errors: UserError → plain text (red toast), anything else → generic message ──
// htmx requests get plain text (shown as a red toast); a page opened directly gets a page.
const sendError = (req: { headers: Record<string, unknown> }, reply: FastifyReply, code: number, message: string) => {
  if (req.headers['hx-request']) return reply.code(code).type('text/plain; charset=utf-8').send(translate(message));
  return reply.code(code).type('text/html; charset=utf-8').send(String(errorScreen(message)));
};
app.setErrorHandler((err, req, reply) => {
  if (err instanceof UserError) return sendError(req, reply, 422, err.message);
  req.log.error(err);
  return sendError(req, reply, 500, 'Something went wrong. Try again.');
});
app.setNotFoundHandler((req, reply) => sendError(req, reply, 404, 'This page does not exist.'));

// ── who may open what (login, admin-only ERP) ──
installGuards(app, db);

// ── routes ──
app.get('/', (req, reply) => reply.redirect('/pos'));
app.get('/kassa', (req, reply) => reply.redirect('/pos')); // old address
await app.register(authRoutes, { db });
await app.register(posRoutes, { db });
await app.register(adminRoutes, { db });

// ── start ──
const port = Number(process.env.PORT ?? 8000);
// only reachable from this computer; set HOST=0.0.0.0 in .env to allow other devices (e.g. a tablet)
await app.listen({ port, host: process.env.HOST ?? '127.0.0.1' });
console.log(`Passengers POS: http://localhost:${port}/pos`);

// ── a shift left open after 02:00 closes by itself (it belongs to that working day) ──
const closeOverdue = () => { try { closeOverdueShift(db); } catch (err) { app.log.error(err); } };
closeOverdue();
const dayEnd = setInterval(closeOverdue, 60_000);

// ── printing: send queued tickets every second (never blocks a sale) ──
const printer = setInterval(() => {
  processQueue(db).catch((err) => app.log.error(err));
}, 1000);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    clearInterval(printer);
    clearInterval(dayEnd);
    await app.close();
    db.close();
    process.exit(0);
  });
}
