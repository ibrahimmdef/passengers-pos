// ─────────────────────────────────────────────────────────────
// ÜNVANLAR: HESABATLAR
//
//   GET /reports/staff?month=2026-11   aylıq işçi istifadəsi
// ─────────────────────────────────────────────────────────────
import type { FastifyInstance } from 'fastify';
import type { Db } from '../database/db.ts';
import { staffUsage, currentMonth, shiftMonth } from '../logic/reports.ts';
import { staffReportScreen } from '../screens/staff-report.ts';

export default async function reportRoutes(app: FastifyInstance, { db }: { db: Db }) {
  app.get<{ Querystring: { month?: string } }>('/reports/staff', (req, reply) => {
    const thisMonth = currentMonth();
    const asked = /^\d{4}-\d{2}$/.test(req.query.month ?? '') ? req.query.month! : thisMonth;
    const month = asked > thisMonth ? thisMonth : asked; // gələcək ay yoxdur

    const screen = staffReportScreen({
      ...staffUsage(db, month),
      previousMonth: shiftMonth(month, -1),
      nextMonth: shiftMonth(month, 1),
      isCurrentMonth: month === thisMonth,
    });
    reply.type('text/html; charset=utf-8').send(screen.toString());
  });
}
