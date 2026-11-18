// ─────────────────────────────────────────────────────────────
// ÜNVANLAR: KASSA
// Hər sətir: "bu ünvana müraciət olunanda → bunu et → bu ekranı göstər".
//
//   GET  /kassa                         masalar ekranı
//   GET  /kassa/tables/:id              masanın sifariş ekranı
//   POST /kassa/tables/:id/items        məhsul əlavə et
//   POST /kassa/items/:itemId/inc|dec   miqdar +1 / −1
//   GET  /kassa/tables/:id/pay          ödəniş pəncərəsini aç
//   POST /kassa/tables/:id/pay          ödənişi təsdiqlə
//   POST /kassa/tables/:id/staff        işçi istifadəsi kimi bağla
//   POST /kassa/tables/:id/void         sifarişi ləğv et
// ─────────────────────────────────────────────────────────────
import type { FastifyInstance, FastifyReply } from 'fastify';
import { type Db, all } from '../database/db.ts';
import * as orders from '../logic/orders.ts';
import { azn, orderNo, parseAzn } from '../logic/money.ts';
import type { Category, Product } from '../logic/types.ts';
import type { SafeHtml } from '../screens/html.ts';
import { tablesScreen, tablesGrid } from '../screens/tables.ts';
import { orderScreen, catalog, orderPanel } from '../screens/order.ts';
import { paymentSheet } from '../screens/payment.ts';

type IdParams = { Params: { id: string } };

export default async function kassaRoutes(app: FastifyInstance, { db }: { db: Db }) {
  // ── köməkçilər ──
  const send = (reply: FastifyReply, content: SafeHtml) =>
    reply.type('text/html; charset=utf-8').send(content.toString());

  /** Sifariş dəyişdi → sol tərəfdəki məhsul kartları özünü yeniləsin. */
  const sendPanel = (reply: FastifyReply, tableId: number) => {
    reply.header('HX-Trigger', 'order-changed');
    return send(reply, orderPanel(orders.getTable(db, tableId), orders.openOrder(db, tableId)));
  };

  /** Sifariş bağlandı → masalar ekranına qayıt və orada nəticəni göstər. */
  const backToTables = (reply: FastifyReply, orderId: number | string = '') =>
    reply.header('HX-Redirect', `/kassa?done=${orderId}`).send('');

  const categories = () => all<Category>(db, 'SELECT * FROM categories ORDER BY sort, name');
  const productsIn = (categoryId: number) =>
    all<Product>(db, 'SELECT * FROM products WHERE category_id = ? AND active = 1 ORDER BY sort, name', categoryId);

  function catalogData(tableId: number, wantedCategory?: string) {
    const cats = categories();
    const categoryId = Number(wantedCategory) || cats[0]?.id || 0;
    return {
      table: orders.getTable(db, tableId),
      categories: cats,
      categoryId,
      products: productsIn(categoryId),
      order: orders.openOrder(db, tableId),
    };
  }

  // ── masalar ──
  app.get<{ Querystring: { done?: string } }>('/kassa', (req, reply) => {
    const finished = req.query.done ? orders.getOrder(db, Number(req.query.done)) : null;
    send(reply, tablesScreen(orders.tablesOverview(db), finishedMessage(finished)));
  });

  app.get('/kassa/tables-grid', (req, reply) => {
    send(reply, tablesGrid(orders.tablesOverview(db)));
  });

  // ── masanın sifarişi ──
  app.get<IdParams>('/kassa/tables/:id', (req, reply) => {
    send(reply, orderScreen(catalogData(Number(req.params.id))));
  });

  app.get<IdParams & { Querystring: { cat?: string } }>('/kassa/tables/:id/catalog', (req, reply) => {
    send(reply, catalog(catalogData(Number(req.params.id), req.query.cat)));
  });

  app.post<IdParams & { Body: { product_id: string } }>('/kassa/tables/:id/items', (req, reply) => {
    const tableId = Number(req.params.id);
    orders.addItem(db, tableId, Number(req.body.product_id));
    sendPanel(reply, tableId);
  });

  app.post<{ Params: { itemId: string; op: string } }>('/kassa/items/:itemId/:op', (req, reply) => {
    const delta = req.params.op === 'inc' ? 1 : req.params.op === 'dec' ? -1 : null;
    if (delta === null) return reply.code(404).send('Not found');
    const tableId = orders.changeQty(db, Number(req.params.itemId), delta);
    sendPanel(reply, tableId);
  });

  app.post<IdParams>('/kassa/tables/:id/void', (req, reply) => {
    const tableId = Number(req.params.id);
    const order = orders.openOrder(db, tableId);
    orders.voidOrder(db, tableId);
    backToTables(reply, order?.id);
  });

  // ── bağlamaq: ödəniş və ya işçi istifadəsi ──
  app.get<IdParams>('/kassa/tables/:id/pay', (req, reply) => {
    const table = orders.getTable(db, Number(req.params.id));
    const order = orders.openOrder(db, table.id);
    if (!order || order.items.length === 0) throw new orders.UserError('Nothing to pay: the order is empty.');
    send(reply, paymentSheet(table, order));
  });

  app.post<IdParams & { Body: { method: string; received?: string } }>('/kassa/tables/:id/pay', (req, reply) => {
    const received = req.body.received ? parseAzn(req.body.received) : null;
    if (req.body.received && received === null) throw new orders.UserError('Cash received is not a valid amount.');
    const result = orders.pay(db, Number(req.params.id), { method: req.body.method, received });
    backToTables(reply, result.orderId);
  });

  app.post<IdParams>('/kassa/tables/:id/staff', (req, reply) => {
    const result = orders.closeStaff(db, Number(req.params.id));
    backToTables(reply, result.orderId);
  });
}

/** Masalar ekranında göstəriləcək bildiriş: "#004 paid · Change 5.00 ₼" */
function finishedMessage(order: ReturnType<typeof orders.getOrder>): string | null {
  if (!order) return null;
  const no = orderNo(order.day_no);
  switch (order.status) {
    case 'paid':
      return order.payment_method === 'cash' ? `${no} paid · Change ${azn(order.change_given ?? 0)}` : `${no} paid by card`;
    case 'staff':
      return `${no} recorded as staff use`;
    case 'void':
      return `${no} cancelled`;
    default:
      return null;
  }
}
