// ─────────────────────────────────────────────────────────────
// GUARDS: who may open which page
//
//   • Every request reads the session cookie and finds the person (req.user).
//   • First run (no admin PIN yet) → everything goes to /setup.
//   • Not logged in → /pos/login.
//   • /admin (ERP) → admins only.
//   • Static files, the login pages, /pos/lock and /setup are always open.
// For htmx requests the redirect is sent as an HX-Redirect header,
// so the whole page moves instead of a piece of it.
// ─────────────────────────────────────────────────────────────
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../database/db.ts';
import * as auth from '../logic/auth.ts';
import { getSettings } from '../logic/settings.ts';
import { setLanguage } from '../lang/index.ts';

declare module 'fastify' {
  interface FastifyRequest {
    /** The logged-in person, or null */
    user: auth.User | null;
  }
}

export const SESSION_COOKIE = 'pos_session';
const SESSION_SECONDS = 12 * 60 * 60;

const PUBLIC_PREFIXES = ['/css/', '/js/', '/img/', '/vendor/', '/pos/login', '/pos/lock', '/setup', '/favicon'];

export function readCookie(req: FastifyRequest, name: string): string | undefined {
  const header = req.headers.cookie ?? '';
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

export function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.header('Set-Cookie', `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_SECONDS}`);
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.header('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
}

/** Redirect that also works for htmx requests. */
export function goTo(req: FastifyRequest, reply: FastifyReply, url: string) {
  if (req.headers['hx-request']) return reply.header('HX-Redirect', url).send('');
  return reply.redirect(url, 303);
}

export function installGuards(app: FastifyInstance, db: Db): void {
  app.decorateRequest('user', null);

  app.addHook('onRequest', async (req, reply) => {
    // the language chosen in ERP → Settings, for the whole café
    setLanguage(getSettings(db).language);
    req.user = auth.userForSession(db, readCookie(req, SESSION_COOKIE));
    const path = req.url.split('?')[0] ?? '/';
    if (PUBLIC_PREFIXES.some((p) => path.startsWith(p))) return;

    if (auth.needsSetup(db)) return goTo(req, reply, '/setup');
    if (!req.user) return goTo(req, reply, `/pos/login?next=${encodeURIComponent(path)}`);
    if (path.startsWith('/admin') && req.user.role !== 'admin') {
      return goTo(req, reply, `/pos?error=${encodeURIComponent('Only an admin can open the ERP.')}`);
    }
  });
}
