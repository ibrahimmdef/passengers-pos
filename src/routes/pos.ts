// ─────────────────────────────────────────────────────────────
// ROUTES: POS
// Each route: "when this address is called → do this → show this screen".
//
//   GET  /pos                         tables screen
//   GET  /pos/tables/:id              order screen for a table
//   POST /pos/tables/:id/items        add a product (sheet=1: chosen in a window, close it; choices = "12,14")
//   GET  /pos/tables/:id/choose/:productId  window to choose the syrups of a Lemonade
//   GET  /pos/tables/:id/kinds        window to choose a kind ("Syrup" → Vanilla, Caramel …)
//   POST /pos/items/:itemId/inc|dec   quantity +1 / −1
//   GET  /pos/tables/:id/pay          open the payment sheet
//   POST /pos/tables/:id/pay          confirm payment
//   POST /pos/tables/:id/bill         print the guest's bill before payment (order stays open)
//   POST /pos/tables/:id/staff        close as staff use
//   POST /pos/tables/:id/void         cancel the order (made=1: what the bar made is waste)
//   POST /pos/tables/:id/send         send new items to the bar (prints a bar ticket)
//   POST /pos/print/retry             print failed tickets again
//   GET  /pos/cash-out                "Cash out" sheet (cash taken from the drawer)
//   POST /pos/cash-out                write it down
//   POST /pos/cash-out/:id/remove     remove a mistaken one (open shift only)
//
// Every page here needs a logged-in person (see guards.ts).
// The tables and order screens also need an open shift, otherwise → /pos/shift/open.
// ─────────────────────────────────────────────────────────────
import { translate } from '../lang/index.ts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { type Db, all } from '../database/db.ts';
import * as orders from '../logic/orders.ts';
import { azn, orderNo, parseAzn } from '../logic/money.ts';
import type { Category, Product } from '../logic/types.ts';
import { html, type SafeHtml } from '../screens/html.ts';
import { tablesScreen, tablesGrid } from '../screens/tables.ts';
import { orderScreen, catalog, orderPanel, kindSheet, chooseSheet } from '../screens/order.ts';
import { paymentSheet } from '../screens/payment.ts';
import { discountSheet, type DiscountTab } from '../screens/discount.ts';
import { lowItems } from '../logic/stock.ts';
import { splitKind, getProduct } from '../logic/catalog.ts';
import { choicesOf } from '../logic/choices.ts';
import { flashFrom, type PosContext } from '../screens/layout.ts';
import { currentShift } from '../logic/shifts.ts';
import { getSettings } from '../logic/settings.ts';
import { failedCount, retry } from '../logic/printing.ts';
import * as expenses from '../logic/expenses.ts';
import { cashOutSheet } from '../screens/cash-out.ts';
import { UserError } from '../logic/errors.ts';
import { logChange } from '../logic/audit.ts';

type IdParams = { Params: { id: string } };

export default async function posRoutes(app: FastifyInstance, { db }: { db: Db }) {
  // ── helpers ──
  const send = (reply: FastifyReply, content: SafeHtml) =>
    reply.type('text/html; charset=utf-8').send(content.toString());

  /** Order changed → tell the product tiles on the left to refresh. */
  const sendPanel = (reply: FastifyReply, tableId: number, closeSheet = false) => {
    reply.header('HX-Trigger', closeSheet ? headerJson({ 'order-changed': true, 'close-sheet': true }) : 'order-changed');
    return send(reply, orderPanel(orders.getTable(db, tableId), orders.openOrder(db, tableId), getSettings(db).printBar));
  };

  /** Order closed → go back to the tables screen and show the result there. */
  const backToTables = (reply: FastifyReply, orderId: number | string = '') =>
    reply.header('HX-Redirect', `/pos?done=${orderId}`).send('');

  /** Who is working + the open shift; null means "open a shift first". */
  const posContext = (req: FastifyRequest): PosContext | null => {
    const shift = currentShift(db);
    return shift && req.user ? { user: req.user, shift, printFailures: failedCount(db) } : null;
  };
  const userId = (req: FastifyRequest) => req.user?.id ?? null;

  const categories = () => all<Category>(db, 'SELECT * FROM categories WHERE active = 1 ORDER BY sort, name');
  const productsIn = (categoryId: number) =>
    all<Product>(db, 'SELECT * FROM products WHERE category_id = ? AND active = 1 ORDER BY sort, name', categoryId);

  function catalogData(tableId: number, wantedCategory?: string) {
    const cats = categories();
    const categoryId = Number(wantedCategory) || cats[0]?.id || 0;
    return {
      barTickets: getSettings(db).printBar,
      table: orders.getTable(db, tableId),
      categories: cats,
      categoryId,
      products: productsIn(categoryId),
      order: orders.openOrder(db, tableId),
    };
  }

  // ── tables ──
  app.get<{ Querystring: { done?: string; saved?: string; error?: string } }>('/pos', (req, reply) => {
    const ctx = posContext(req);
    if (!ctx) {
      // keep a message (e.g. "Only an admin can open the ERP.") on the way to the shift screen
      const keep = req.query.error ? `?error=${encodeURIComponent(req.query.error)}` : '';
      return reply.redirect(`/pos/shift/open${keep}`, 303);
    }
    const finished = req.query.done ? orders.getOrder(db, Number(req.query.done)) : null;
    const message = finishedMessage(finished);
    const flash = message ? { message, tone: 'ready' as const } : flashFrom(req.query);
    // after a sale: did it take something that is now running low?
    const low = finished && finished.status !== 'void' ? lowItems(db, finished.id) : [];
    send(reply, tablesScreen(orders.tablesOverview(db), ctx, flash, low));
  });

  app.get('/pos/tables-grid', (req, reply) => {
    send(reply, tablesGrid(orders.tablesOverview(db)));
  });

  // ── order on a table ──
  app.get<IdParams>('/pos/tables/:id', (req, reply) => {
    const ctx = posContext(req);
    if (!ctx) return reply.redirect('/pos/shift/open', 303);
    send(reply, orderScreen(catalogData(Number(req.params.id)), ctx));
  });

  app.get<IdParams & { Querystring: { cat?: string } }>('/pos/tables/:id/catalog', (req, reply) => {
    send(reply, catalog(catalogData(Number(req.params.id), req.query.cat)));
  });

  app.post<IdParams & { Body: { product_id: string; sheet?: string; choices?: string } }>('/pos/tables/:id/items', (req, reply) => {
    const tableId = Number(req.params.id);
    orders.addItem(db, tableId, Number(req.body.product_id), userId(req),
      (req.body.choices ?? '').split(',').filter(Boolean).map(Number));
    sendPanel(reply, tableId, Boolean(req.body.sheet));
  });

  app.get<IdParams & { Querystring: { cat?: string; group?: string } }>('/pos/tables/:id/kinds', (req, reply) => {
    const table = orders.getTable(db, Number(req.params.id));
    const group = req.query.group ?? '';
    const kinds = productsIn(Number(req.query.cat)).filter((p) => splitKind(p.name)?.group === group);
    if (kinds.length === 0) throw new UserError('Nothing to choose from. Refresh the screen.');
    send(reply, kindSheet(table, group, kinds, orders.openOrder(db, table.id)));
  });

  app.get<{ Params: { id: string; productId: string } }>('/pos/tables/:id/choose/:productId', (req, reply) => {
    const table = orders.getTable(db, Number(req.params.id));
    const product = getProduct(db, Number(req.params.productId));
    const choices = choicesOf(db, product.id);
    if (!product.active || product.choose_count === 0 || choices.length === 0) throw new UserError('Nothing to choose from. Refresh the screen.');
    send(reply, chooseSheet(table, product, choices));
  });

  app.post<{ Params: { itemId: string; op: string } }>('/pos/items/:itemId/:op', (req, reply) => {
    const delta = req.params.op === 'inc' ? 1 : req.params.op === 'dec' ? -1 : null;
    if (delta === null) return reply.code(404).send('Not found');
    const tableId = orders.changeQty(db, Number(req.params.itemId), delta, userId(req));
    sendPanel(reply, tableId);
  });

  app.post<IdParams & { Body: { made?: string } }>('/pos/tables/:id/void', (req, reply) => {
    const tableId = Number(req.params.id);
    const order = orders.openOrder(db, tableId);
    orders.voidOrder(db, tableId, userId(req), req.body?.made === '1');
    if (order) {
      logChange(db, userId(req), 'POS', `Order ${orderNo(order.day_no)} cancelled`,
        `${order.items.map((i) => `${i.qty}× ${i.name}${i.choice ? ` (${i.choice})` : ''}`).join(', ')} · ${azn(order.total)}${req.body?.made === '1' ? ' · made → waste' : ''}`);
    }
    backToTables(reply, order?.id);
  });

  app.post<IdParams>('/pos/tables/:id/send', (req, reply) => {
    const tableId = Number(req.params.id);
    const sent = orders.sendToBar(db, tableId, userId(req));
    reply.header('HX-Trigger', headerJson({ 'order-changed': true, toast: translate(`Sent to the bar · ${sent} ${sent === 1 ? 'item' : 'items'}`) }));
    return send(reply, orderPanel(orders.getTable(db, tableId), orders.openOrder(db, tableId), getSettings(db).printBar));
  });

  /** The guest's bill before payment (the order stays open) */
  app.post<IdParams>('/pos/tables/:id/bill', (req, reply) => {
    orders.printBill(db, Number(req.params.id), userId(req));
    reply.header('HX-Trigger', headerJson({ toast: translate('Bill sent to the printer') }));
    return reply.code(204).send();
  });

  app.post('/pos/print/retry', (req, reply) => {
    retry(db);
    return reply.redirect(`/pos?saved=${encodeURIComponent('Printing again…')}`, 303);
  });

  // ── cash out: money taken from the drawer ──
  /** Back to the tables with a green or red toast */
  const toTables = (reply: FastifyReply, work: () => string) => {
    try {
      return reply.redirect(`/pos?saved=${encodeURIComponent(work())}`, 303);
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      return reply.redirect(`/pos?error=${encodeURIComponent(err.message)}`, 303);
    }
  };

  app.get('/pos/cash-out', (req, reply) => {
    const shift = currentShift(db);
    if (!shift) throw new UserError('Open a shift first.');
    send(reply, cashOutSheet({
      list: expenses.shiftCashOuts(db, shift.id), choices: expenses.expenseChoices(db),
      people: expenses.salaryPeople(db), suppliers: expenses.payableSuppliers(db),
    }));
  });

  app.post<{ Body: { amount?: string; category?: string; note?: string; payee?: string } }>('/pos/cash-out', (req, reply) => {
    toTables(reply, () => {
      const amount = parseAzn(req.body.amount);
      const e = expenses.getExpense(db, expenses.cashOut(db, userId(req), amount, req.body.category ?? '', req.body.note ?? '', req.body.payee ?? ''));
      logChange(db, userId(req), 'POS', `Cash out ${azn(e.amount)}`, `${expenses.categoryLabel(e.category)} · ${expenses.expenseText(e)}`);
      return `Cash out ${azn(e.amount)} written down · ${expenses.expenseText(e)}`;
    });
  });

  app.post<IdParams>('/pos/cash-out/:id/remove', (req, reply) => {
    toTables(reply, () => {
      const shift = currentShift(db);
      if (!shift) throw new UserError('No shift is open.');
      const e = expenses.getExpense(db, Number(req.params.id));
      expenses.removeExpense(db, Number(req.params.id), shift.id);
      logChange(db, userId(req), 'POS', 'Cash out removed', `${azn(e.amount)} · ${expenses.categoryLabel(e.category)} · ${expenses.expenseText(e)}`);
      return 'Cash out removed';
    });
  });

  // ── closing: payment or staff use ──
  app.get<IdParams>('/pos/tables/:id/pay', (req, reply) => {
    const table = orders.getTable(db, Number(req.params.id));
    const order = orders.openOrder(db, table.id);
    if (!order || order.items.length === 0) throw new orders.UserError('Nothing to pay: the order is empty.');
    send(reply, paymentSheet(table, order));
  });

  // ── discount (before Pay): a % or a fixed amount ──
  const discountSheetFor = (tableId: number, tab: DiscountTab) => {
    const table = orders.getTable(db, tableId);
    const order = orders.openOrder(db, table.id);
    if (!order || order.items.length === 0) throw new UserError('Add items before a discount.');
    return discountSheet(table, order, tab);
  };

  app.get<IdParams & { Querystring: { tab?: string } }>('/pos/tables/:id/discount', (req, reply) => {
    const tab: DiscountTab = req.query.tab === 'amount' || req.query.tab === 'treat' ? req.query.tab : 'percent';
    send(reply, discountSheetFor(Number(req.params.id), tab));
  });

  /** Treat ("ikram"): one more / one less of a line is free. Answers with the Treat tab; the order panel refreshes. */
  app.post<{ Params: { itemId: string; op: string } }>('/pos/treat/:itemId/:op', (req, reply) => {
    const delta = req.params.op === 'inc' ? 1 : req.params.op === 'dec' ? -1 : null;
    if (delta === null) return reply.code(404).send('Not found');
    const tableId = orders.changeTreat(db, Number(req.params.itemId), delta);
    const panel = orderPanel(orders.getTable(db, tableId), orders.openOrder(db, tableId), getSettings(db).printBar, true);
    send(reply, html`${discountSheetFor(tableId, 'treat')}${panel}`);
  });

  app.post<IdParams & { Body: { percent?: string; amount?: string } }>('/pos/tables/:id/discount', (req, reply) => {
    const tableId = Number(req.params.id);
    const typed = (req.body.amount ?? '').trim();
    const amount = typed ? parseAzn(typed) : null;
    if (typed && amount === null) throw new UserError('Enter the discount, for example 2.00.');
    orders.setDiscount(db, tableId, Number(req.body.percent || 0), amount || null);
    reply.header('HX-Trigger', headerJson({ 'order-changed': true, 'close-sheet': true }));
    return send(reply, orderPanel(orders.getTable(db, tableId), orders.openOrder(db, tableId), getSettings(db).printBar));
  });

  /** method = cash | card | split; received = cash handed over; card_part = split's card amount */
  app.post<IdParams & { Body: { method: string; received?: string; card_part?: string } }>('/pos/tables/:id/pay', (req, reply) => {
    const received = req.body.method === 'cash' && req.body.received ? parseAzn(req.body.received) : null;
    if (req.body.method === 'cash' && req.body.received && received === null) throw new orders.UserError('Cash received is not a valid amount.');
    const cardPart = req.body.method === 'split' ? parseAzn(req.body.card_part) : null;
    const result = orders.pay(db, Number(req.params.id), { method: req.body.method, received, cardPart }, userId(req));
    backToTables(reply, result.orderId);
  });

  app.post<IdParams>('/pos/tables/:id/staff', (req, reply) => {
    const result = orders.closeStaff(db, Number(req.params.id), userId(req));
    backToTables(reply, result.orderId);
  });
}

/** Toast shown on the tables screen: "#004 paid · Change 5.00 ₼" */
function finishedMessage(order: ReturnType<typeof orders.getOrder>): string | null {
  if (!order) return null;
  const no = orderNo(order.day_no);
  switch (order.status) {
    case 'paid':
      if (order.cash_amount && order.card_amount) return `${no} paid · Cash ${azn(order.cash_amount)} + Card ${azn(order.card_amount)}`;
      return order.card_amount ? `${no} paid by card` : `${no} paid · Change ${azn(order.change_given ?? 0)}`;
    case 'staff':
      return `${no} recorded as staff use`;
    case 'void':
      return `${no} cancelled`;
    default:
      return null;
  }
}

/** JSON for an HTTP header: headers are ASCII only, so "·" or "ə" become \u escapes. */
function headerJson(value: unknown): string {
  return JSON.stringify(value).replace(/[\u007f-\uffff]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}
