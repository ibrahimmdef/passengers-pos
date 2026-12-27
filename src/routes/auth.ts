// ─────────────────────────────────────────────────────────────
// ROUTES: LOGIN AND SHIFTS
//
//   GET  /setup                 first run: create the admin
//   POST /setup
//   GET  /pos/login             who's working? (cards; ?next=/admin = ERP login, admins only)
//   GET  /pos/login/:id         same screen with the PIN pad for one person
//   POST /pos/login/:id         check the PIN, start a session
//   GET  /pos/switch(/:id)      "Switch user" sheet inside the POS
//   POST /pos/switch/:id        new person takes over, page stays where it is
//   POST /pos/lock              end the session (also GET, for the idle timer)
//   GET  /pos/shift/open        open a shift (cash in drawer)
//   POST /pos/shift/open
//   GET  /pos/shift/close       summary + cash count
//   POST /pos/shift/close       action=close → close; action=handover → pick the next person
//   POST /pos/shift/x           print an X report of the open shift
//   GET  /pos/reports           recent days and shifts: open / print any report later
//   GET  /pos/day/:date         report of a whole working day (all shifts); POST …/print prints it
//   GET  /pos/shift/handover    who takes over? (+ their PIN)
//   POST /pos/shift/handover/:id  check their PIN, close + open for them in one step
//   GET  /pos/shift/:id         Z report of a shift
//   POST /pos/shift/:id/print   print the Z report
//   Reports: an admin sees every day; everyone else only today's working day (checked here, not just hidden).
// ─────────────────────────────────────────────────────────────
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Db } from '../database/db.ts';
import { UserError } from '../logic/errors.ts';
import { parseAzn, businessDate } from '../logic/money.ts';
import * as auth from '../logic/auth.ts';
import * as shifts from '../logic/shifts.ts';
import type { SafeHtml } from '../screens/html.ts';
import { flashFrom } from '../screens/layout.ts';
import { loginScreen, setupScreen, switchUserSheet } from '../screens/login.ts';
import { openShiftScreen, closeShiftScreen, zReportScreen, handoverScreen, reportsScreen, dayReportScreen } from '../screens/shift.ts';
import { all } from '../database/db.ts';
import { getSettings } from '../logic/settings.ts';
import { printShiftReport, printDayReport } from '../logic/printing.ts';
import { dayReport, workDays } from '../logic/reports.ts';
import { lowItems } from '../logic/stock.ts';
import { SESSION_COOKIE, readCookie, setSessionCookie, clearSessionCookie, goTo } from './guards.ts';

type Flashy = { saved?: string; error?: string; next?: string };
type Form = Record<string, string | undefined>;

/** Only allow going back to our own pages after login. */
function safeNext(next: string | undefined): string {
  const ok = next && next.startsWith('/') && !next.startsWith('//') && !/^\/pos\/(lock|login|switch)/.test(next);
  return ok ? next : '/pos';
}

const withError = (url: string, message: string) => `${url}${url.includes('?') ? '&' : '?'}error=${encodeURIComponent(message)}`;

/** Admins see the reports of every day, everyone else only of the current working day (it ends at 02:00). */
const maySee = (user: auth.User | null, workDay: string) => user?.role === 'admin' || workDay === businessDate();
const ONLY_TODAY = withError('/pos/reports', 'You can see today’s reports only. Ask an admin for older ones.');

export default async function authRoutes(app: FastifyInstance, { db }: { db: Db }) {
  const send = (reply: FastifyReply, content: SafeHtml) => reply.type('text/html; charset=utf-8').send(content.toString());

  // ── first run ──
  app.get<{ Querystring: Flashy }>('/setup', (req, reply) => {
    if (!auth.needsSetup(db)) return reply.redirect('/pos/login', 303);
    send(reply, setupScreen(flashFrom(req.query)));
  });

  app.post<{ Body: Form }>('/setup', (req, reply) => {
    try {
      if (req.body.pin !== req.body.pin2) throw new UserError('The two PINs are different.');
      const adminId = auth.setupFirstAdmin(db, req.body.name ?? '', req.body.pin ?? '');
      setSessionCookie(reply, auth.login(db, adminId, req.body.pin ?? ''));
      return reply.redirect('/pos', 303);
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      return reply.redirect(withError('/setup', err.message), 303);
    }
  });

  // ── login ──
  app.get<{ Querystring: Flashy }>('/pos/login', (req, reply) => {
    if (auth.needsSetup(db)) return reply.redirect('/setup', 303);
    send(reply, loginScreen({ users: auth.loginUsers(db), selected: null, next: safeNext(req.query.next), flash: flashFrom(req.query) }));
  });

  app.get<{ Params: { id: string }; Querystring: Flashy }>('/pos/login/:id', (req, reply) => {
    const users = auth.loginUsers(db);
    const selected = users.find((u) => u.id === Number(req.params.id)) ?? null;
    send(reply, loginScreen({ users, selected, next: safeNext(req.query.next), flash: flashFrom(req.query) }));
  });

  app.post<{ Params: { id: string }; Body: Form }>('/pos/login/:id', (req, reply) => {
    const next = safeNext(req.body.next);
    try {
      const token = auth.login(db, Number(req.params.id), req.body.pin ?? '');
      setSessionCookie(reply, token);
      return reply.redirect(next, 303);
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      return reply.redirect(withError(`/pos/login/${req.params.id}?next=${encodeURIComponent(next)}`, err.message), 303);
    }
  });

  // ── switch user inside the POS (someone is already logged in) ──
  app.get('/pos/switch', (req, reply) => {
    send(reply, switchUserSheet(auth.loginUsers(db), req.user!, null));
  });

  app.get<{ Params: { id: string } }>('/pos/switch/:id', (req, reply) => {
    const users = auth.loginUsers(db);
    const selected = users.find((u) => u.id === Number(req.params.id)) ?? null;
    send(reply, switchUserSheet(users, req.user!, selected));
  });

  app.post<{ Params: { id: string }; Body: Form }>('/pos/switch/:id', (req, reply) => {
    // a wrong PIN throws UserError → red toast, the sheet stays open
    const token = auth.login(db, Number(req.params.id), req.body.pin ?? '');
    auth.logout(db, readCookie(req, SESSION_COOKIE));
    setSessionCookie(reply, token);
    return reply.header('HX-Refresh', 'true').send('');
  });

  const lock = (req: Parameters<typeof readCookie>[0], reply: FastifyReply) => {
    auth.logout(db, readCookie(req, SESSION_COOKIE));
    clearSessionCookie(reply);
    return goTo(req, reply, '/pos/login');
  };
  app.post('/pos/lock', lock);
  app.get('/pos/lock', lock);

  // ── shifts ──
  app.get<{ Querystring: Flashy }>('/pos/shift/open', (req, reply) => {
    if (shifts.currentShift(db)) return reply.redirect('/pos', 303);
    const last = shifts.listShifts(db, 1)[0] ?? null;
    send(reply, openShiftScreen(req.user!, last, last !== null && maySee(req.user, last.work_day), flashFrom(req.query)));
  });

  app.post<{ Body: Form }>('/pos/shift/open', (req, reply) => {
    try {
      const cash = parseAzn(req.body.cash);
      if (cash === null) throw new UserError('Enter the cash in the drawer, for example 50.00.');
      shifts.openShift(db, req.user!.id, cash);
      return reply.redirect(`/pos?saved=${encodeURIComponent('Shift opened')}`, 303);
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      return reply.redirect(withError('/pos/shift/open', err.message), 303);
    }
  });

  app.get<{ Querystring: Flashy }>('/pos/shift/close', (req, reply) => {
    const shift = shifts.currentShift(db);
    if (!shift) return reply.redirect('/pos/shift/open', 303);
    send(reply, closeShiftScreen(shifts.shiftSummary(db, shift.id), getSettings(db).printReports, flashFrom(req.query), lowItems(db)));
  });

  app.post<{ Body: Form }>('/pos/shift/close', (req, reply) => {
    try {
      const counted = parseAzn(req.body.counted);
      if (counted === null) throw new UserError('Enter the cash you counted, for example 245.50.');
      if (lowItems(db).length > 0 && req.body.low_seen !== 'on') throw new UserError('Tick “I saw the list” under Running low.');
      if (req.body.action === 'handover') {
        return reply.redirect(`/pos/shift/handover?counted=${counted}&note=${encodeURIComponent(req.body.note ?? '')}`, 303);
      }
      const closed = shifts.closeShift(db, req.user!.id, counted, req.body.note ?? '');
      return reply.redirect(`/pos/shift/${closed.id}`, 303);
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      return reply.redirect(withError('/pos/shift/close', err.message), 303);
    }
  });

  app.post<{ Querystring: { back?: string } }>('/pos/shift/x', (req, reply) => {
    const back = req.query.back === '/pos/reports' ? '/pos/reports' : '/pos/shift/close';
    try {
      const shift = shifts.currentShift(db);
      if (!shift) throw new UserError('No shift is open.');
      printShiftReport(db, 'X', shift.id);
      return reply.redirect(`${back}?saved=${encodeURIComponent('X report sent to the printer')}`, 303);
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      return reply.redirect(withError(back, err.message), 303);
    }
  });

  app.get<{ Querystring: Flashy }>('/pos/reports', (req, reply) => {
    const revenue = new Map(all<{ shift_id: number; revenue: number }>(db,
      "SELECT shift_id, sum(total) AS revenue FROM orders WHERE status = 'paid' AND shift_id IS NOT NULL GROUP BY shift_id")
      .map((r) => [r.shift_id, r.revenue]));
    const list = shifts.listShifts(db, 20).filter((s) => maySee(req.user, s.work_day)).map((s) => ({ ...s, revenue: revenue.get(s.id) ?? 0 }));
    send(reply, reportsScreen(workDays(db).filter((d) => maySee(req.user, d.date)), list, getSettings(db).printReports, req.user?.role !== 'admin', flashFrom(req.query)));
  });

  // ── whole day ──
  const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  app.get<{ Params: { date: string }; Querystring: Flashy }>('/pos/day/:date', (req, reply) => {
    if (!isDate(req.params.date)) return reply.code(404).send('Not found');
    if (!maySee(req.user, req.params.date)) return reply.redirect(ONLY_TODAY, 303);
    send(reply, dayReportScreen(dayReport(db, req.params.date), getSettings(db).printReports, flashFrom(req.query)));
  });

  app.post<{ Params: { date: string } }>('/pos/day/:date/print', (req, reply) => {
    const { date } = req.params;
    if (!isDate(date)) return reply.code(404).send('Not found');
    if (!maySee(req.user, date)) return reply.redirect(ONLY_TODAY, 303);
    try {
      printDayReport(db, date);
      return reply.redirect(`/pos/day/${date}?saved=${encodeURIComponent('Day report sent to the printer')}`, 303);
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      return reply.redirect(withError(`/pos/day/${date}`, err.message), 303);
    }
  });

  // ── hand over ──
  type HandoverQuery = Flashy & { counted?: string; note?: string; to?: string };
  app.get<{ Querystring: HandoverQuery }>('/pos/shift/handover', (req, reply) => {
    const shift = shifts.currentShift(db);
    if (!shift) return reply.redirect('/pos/shift/open', 303);
    const counted = Number(req.query.counted);
    if (!Number.isInteger(counted) || counted < 0) return reply.redirect(withError('/pos/shift/close', 'Enter the cash you counted first.'), 303);
    const people = auth.loginUsers(db);
    send(reply, handoverScreen({
      people,
      current: req.user!,
      selected: people.find((u) => u.id === Number(req.query.to) && u.id !== req.user!.id) ?? null,
      counted,
      note: req.query.note ?? '',
      openTables: shifts.shiftSummary(db, shift.id).openOrders,
    }, flashFrom(req.query)));
  });

  app.post<{ Params: { id: string }; Body: Form }>('/pos/shift/handover/:id', (req, reply) => {
    const toId = Number(req.params.id);
    const counted = Number(req.body.counted);
    const back = `/pos/shift/handover?counted=${counted}&note=${encodeURIComponent(req.body.note ?? '')}&to=${toId}`;
    try {
      const token = auth.login(db, toId, req.body.pin ?? '');   // the next person proves it's them
      const { opened } = shifts.handOver(db, req.user!.id, toId, counted, req.body.note ?? '');
      auth.logout(db, readCookie(req, SESSION_COOKIE));
      setSessionCookie(reply, token);
      return reply.redirect(`/pos?saved=${encodeURIComponent(`Shift ${opened.shift_no} started for ${opened.opened_by_name}`)}`, 303);
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      return reply.redirect(withError(back, err.message), 303);
    }
  });

  app.get<{ Params: { id: string }; Querystring: Flashy }>('/pos/shift/:id', (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return reply.code(404).send('Not found');
    if (!maySee(req.user, shifts.getShift(db, id).work_day)) return reply.redirect(ONLY_TODAY, 303);
    send(reply, zReportScreen(shifts.shiftSummary(db, id), getSettings(db).printReports, flashFrom(req.query)));
  });

  app.post<{ Params: { id: string } }>('/pos/shift/:id/print', (req, reply) => {
    const id = Number(req.params.id);
    try {
      if (!maySee(req.user, shifts.getShift(db, id).work_day)) return reply.redirect(ONLY_TODAY, 303);
      printShiftReport(db, 'Z', id);
      return reply.redirect(`/pos/shift/${id}?saved=${encodeURIComponent('Z report sent to the printer')}`, 303);
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      return reply.redirect(withError(`/pos/shift/${id}`, err.message), 303);
    }
  });
}
