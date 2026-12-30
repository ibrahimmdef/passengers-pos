// ─────────────────────────────────────────────────────────────
// ROUTES: ERP PANEL
//
//   GET  /admin                     Dashboard
//   GET  /admin/sales?date=...      the day's orders
//   GET  /admin/sales?month=...     the month, day by day
//   GET  /admin/orders/:id          one order: items, payment; Fix payment / Refund
//   POST /admin/orders/:id/payment  fix how a paid order was paid
//   POST /admin/orders/:id/refund   give all the money back (order's shift still open)
//   GET  /admin/products            products + categories
//   GET  /admin/products/new        new product form
//   GET  /admin/products/:id        edit a product
//   POST /admin/products(/:id)      save a product
//   POST /admin/categories(/:id)    add / rename a category
//   GET  /admin/ingredients         ingredients + history
//   POST /admin/ingredients(/:id)   add / edit an ingredient
//   POST /admin/ingredients/:id/stock  Counted / Waste (deliveries: Suppliers)
//   POST /admin/products/:id/recipe set a recipe line (qty 0 = remove)
//   POST /admin/products/:id/choices  "Guest chooses": how many syrups, how much, which ones
//   GET  /admin/stock(/new, /:id)   counted items: list, new item, one item
//   POST /admin/stock               add a counted item (price, cost, stock now, supplier)
//   POST /admin/stock/:id(/details) Count / Waste, or save its details (deliveries: Suppliers)
//   GET  /admin/tables              tables
//   POST /admin/tables(/:id)        add / edit a table (type = an area or Takeaway)
//   POST /admin/table-areas(/:id, /:id/remove)  areas: Floor, Terrace …
//   GET  /admin/staff?month=...     staff use: day by day and per product
//   GET  /admin/usage?month=&date=  ingredient usage (recipe vs real) and stock on any day
//   GET  /admin/log?date=&user=     change log: who changed what (every ERP form writes a line)
//   GET  /admin/period?from=&to=    several months together: turnover, profit, month by month
//   GET  /admin/cash?month=&check=&actual=&date=  cash and bank balance; check a count
//   POST /admin/cash/count | transfer | owner | :id/remove
//   GET  /admin/shifts              all shifts with cash difference
//   GET  /admin/shifts/cash?month=  drawer money from shift to shift (information only)
//   GET  /admin/settings            printing on/off, printer, receipt text, recent prints
//   POST /admin/settings(/test|/retry|/menu|/language)  /menu = which ERP menu items are shown
//   GET  /admin/shifts/:id          one shift: full Z (or X) report
//   GET/POST /admin/shifts/:id/cash-out  a forgotten cash out of a closed shift (…/:expenseId/remove undoes it)
//   POST /admin/shifts/:id/print    print it (Z if closed, X if open) — any time later
//   GET  /admin/expenses?month=...  money in / out of the month, all expenses, "New expense"
//   POST /admin/expenses            add an expense
//   POST /admin/expenses/:id/remove delete a mistaken expense
//   POST /admin/expenses/:id/switch  booked as cash but paid by bank (or the other way): switch it
//   POST /admin/salaries(/:id, /:id/remove, /:id/pay)  monthly payments (salaries + bills) and paying them
//   POST /admin/expense-types(/:id/remove)  your own expense types
//   GET  /admin/suppliers(/:id)     suppliers, what we owe, history
//   POST /admin/suppliers(/:id)     add / edit a supplier
//   POST /admin/suppliers/:id/delivery  goods arrived: stock up, we owe more (maybe paid at once)
//   POST /admin/suppliers/:id/pay   payment to a supplier (an expense, cash or bank)
//   GET / POST /admin/suppliers/:id/new-item  new ingredient, straight onto their list
//   POST /admin/suppliers/:id/items add / remove an item on "what they bring"
//   POST /admin/suppliers/delivery/:id/remove  delete a mistaken delivery (stock taken back)
//   POST /admin/{products,categories,ingredients,suppliers,users,tables}/:id/remove
//                                   Remove: deleted if never used, otherwise hidden
//   GET  /admin/month?month=...     monthly report
//   GET  /admin/users(/:id)         people who can log in
//   POST /admin/users(/:id)         add / edit a person
//
// Forms: after saving, redirect back to the same page and
// show a green "Saved" or a red error toast.
// ─────────────────────────────────────────────────────────────
import type { Line } from '../logic/tickets.ts';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Db } from '../database/db.ts';
import { UserError } from '../logic/errors.ts';
import { azn, businessDate, parseAzn } from '../logic/money.ts';
import * as catalog from '../logic/catalog.ts';
import * as stock from '../logic/stock.ts';
import * as ing from '../logic/ingredients.ts';
import { choiceOptions, saveChoices } from '../logic/choices.ts';
import { allProductCosts, productCost } from '../logic/costs.ts';
import { costFromInput, formatQty, qtyFromDelivery } from '../logic/units.ts';
import * as tablesAdmin from '../logic/tables-admin.ts';
import * as reports from '../logic/reports.ts';
import type { SafeHtml } from '../screens/html.ts';
import type { Flash } from '../screens/admin/layout.ts';
import { dashboardScreen } from '../screens/admin/dashboard.ts';
import { backupStatus } from '../logic/backup-status.ts';
import { diskStatus } from '../logic/disk-health.ts';
import { closeKiosk } from '../logic/kiosk.ts';
import { salesScreen, salesMonthScreen } from '../screens/admin/sales.ts';
import { orderScreen } from '../screens/admin/order.ts';
import * as orders from '../logic/orders.ts';
import { productsScreen, productFormScreen } from '../screens/admin/products.ts';
import { stockScreen, countedNewScreen, countedItemScreen } from '../screens/admin/stock.ts';
import { tablesAdminScreen } from '../screens/admin/tables.ts';
import { staffScreen } from '../screens/admin/staff.ts';
import { ingredientsScreen, ingredientFormScreen } from '../screens/admin/ingredients.ts';
import { usersScreen, userFormScreen, shiftsScreen, shiftDetailScreen, drawerScreen, forgottenCashOutScreen } from '../screens/admin/people.ts';
import { settingsScreen } from '../screens/admin/settings.ts';
import * as settingsLogic from '../logic/settings.ts';
import * as printing from '../logic/printing.ts';
import * as auth from '../logic/auth.ts';
import * as shiftsLogic from '../logic/shifts.ts';
import { all, tx } from '../database/db.ts';
import * as expenses from '../logic/expenses.ts';
import * as payroll from '../logic/payroll.ts';
import * as remove from '../logic/remove.ts';
import * as usage from '../logic/usage.ts';
import * as audit from '../logic/audit.ts';
import { usageScreen } from '../screens/admin/usage.ts';
import { logScreen } from '../screens/admin/log.ts';
import * as cashbank from '../logic/cashbank.ts';
import { cashScreen } from '../screens/admin/cash.ts';
import { periodScreen } from '../screens/admin/period.ts';
import { MENU, ALWAYS_SHOWN, setHiddenMenu } from '../screens/admin/layout.ts';
import * as suppliers from '../logic/suppliers.ts';
import { expensesScreen } from '../screens/admin/expenses.ts';
import { monthReportScreen } from '../screens/admin/month-report.ts';
import { suppliersScreen, supplierScreen, supplierItemsScreen, supplierNewItemScreen } from '../screens/admin/suppliers.ts';

type IdParams = { Params: { id: string } };
type FlashQuery = { Querystring: { saved?: string; error?: string } };
type Form = Record<string, string | undefined>;

export default async function adminRoutes(app: FastifyInstance, { db }: { db: Db }) {
  // ── helpers ──
  const send = (reply: FastifyReply, content: SafeHtml) =>
    reply.type('text/html; charset=utf-8').send(content.toString());

  /** ?saved= / ?error= in the URL → toast */
  const flashFrom = (q: FlashQuery['Querystring']): Flash | null =>
    q.error ? { message: q.error, tone: 'danger' } : q.saved ? { message: q.saved, tone: 'ready' } : null;

  /**
   * Run the form action, then redirect back.
   * Success → ?saved=..., UserError → ?error=...
   * (Post/redirect/get: refreshing the page does not resubmit the form.)
   */
  function handleForm(reply: FastifyReply, backTo: string, work: () => string, errorBackTo = backTo) {
    const req = reply.request;
    try {
      // change log: read the thing before, then write who did what (and what changed)
      const snap = audit.snapshot(db, req.url);
      const message = work();
      audit.logChange(db, req.user?.id ?? null, snap.area, message, audit.changesSince(db, snap) || audit.formSummary(req.body));
      return reply.redirect(`${backTo}${backTo.includes('?') ? '&' : '?'}saved=${encodeURIComponent(message)}`, 303);
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      return reply.redirect(`${errorBackTo}${errorBackTo.includes('?') ? '&' : '?'}error=${encodeURIComponent(err.message)}`, 303);
    }
  }

  // the menu hides what was switched off in Settings
  app.addHook('preHandler', async (req) => {
    if (req.url.startsWith('/admin')) setHiddenMenu(settingsLogic.getSettings(db).hiddenMenu);
  });

  const isOn = (value: string | undefined) => value === 'on';
  const optionalId = (value: string | undefined) => (value && Number(value) > 0 ? Number(value) : null);

  // ── Dashboard ──
  app.get<{ Querystring: { hours?: string } }>('/admin', (req, reply) => {
    const today = businessDate();
    const hoursPeriod = req.query.hours === '7' ? 7 : req.query.hours === '30' ? 30 : 1;
    send(reply, dashboardScreen({
      today: reports.salesSummary(db, today),
      week: reports.dailySales(db, today, 7),
      top: reports.topProducts(db, today),
      lowStock: stock.lowStock(db),
      lowIngredients: ing.lowIngredients(db),
      openTables: reports.openTablesCount(db),
      byType: reports.salesByType(db, today),
      results: reports.dailyResults(db, today, 7),
      hours: reports.salesByHour(db, today, hoursPeriod),
      hoursPeriod,
      month: expenses.monthMoney(db, reports.currentMonth()),
      backup: backupStatus(),
      disk: diskStatus(),
    }));
  });

  // ── Sales ──
  app.get<{ Querystring: { date?: string; month?: string } }>('/admin/sales', (req, reply) => {
    const today = businessDate();
    // Month view: ?month=2026-11 — one row per day
    if (req.query.month !== undefined) {
      const month = monthFrom(req.query.month);
      const r = reports.monthReport(db, month);
      send(reply, salesMonthScreen({
        month, days: r.days, today,
        previousMonth: reports.shiftMonth(month, -1),
        nextMonth: reports.shiftMonth(month, 1),
        isCurrentMonth: month === reports.currentMonth(),
      }));
      return;
    }
    // Day view: ?date=2026-11-18 — every order of the day
    const asked = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date ?? '') ? req.query.date! : today;
    const date = asked > today ? today : asked;
    const shiftDay = (delta: number) => {
      const d = new Date(`${date}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + delta);
      return d.toISOString().slice(0, 10);
    };
    send(reply, salesScreen({
      date,
      previousDay: shiftDay(-1),
      nextDay: shiftDay(1),
      isToday: date === today,
      summary: reports.salesSummary(db, date),
      day: reports.dailyResults(db, date, 1)[0]!,
      orders: reports.ordersOnDate(db, date),
    }));
  });

  // ── One order: fix payment, refund ──
  app.get<IdParams & FlashQuery>('/admin/orders/:id', (req, reply) => {
    const id = Number(req.params.id);
    const order = orders.getOrder(db, id);
    const row = reports.saleRow(db, id);
    if (!order || !row) return reply.redirect('/admin/sales', 303);
    const refundedBy = order.refunded_by ? all<{ name: string }>(db, 'SELECT name FROM users WHERE id = ?', order.refunded_by)[0]?.name ?? null : null;
    send(reply, orderScreen({
      order, row, refundedBy, flash: flashFrom(req.query),
      shiftOpen: order.shift_id !== null && shiftsLogic.currentShift(db)?.id === order.shift_id,
    }));
  });

  app.post<IdParams & { Body: Form }>('/admin/orders/:id/payment', (req, reply) => {
    handleForm(reply, `/admin/orders/${Number(req.params.id)}`, () => {
      const method = req.body.method ?? '';
      orders.fixPayment(db, Number(req.params.id), method, method === 'split' ? parseAzn(req.body.card_part) : null);
      return 'Payment fixed';
    });
  });

  app.post<IdParams & { Body: Form }>('/admin/orders/:id/refund', (req, reply) => {
    handleForm(reply, `/admin/orders/${Number(req.params.id)}`, () => {
      const from = req.body.from ?? 'drawer';
      if (!['drawer', 'cash', 'bank', 'none'].includes(from)) throw new UserError('Choose where the money goes back from.');
      orders.refundOrder(db, Number(req.params.id), req.body.note ?? '', req.user?.id ?? null, from as orders.RefundFrom);
      return from === 'none' ? 'Taken off the sales' : 'Refunded';
    });
  });

  // ── Products ──
  app.get<FlashQuery>('/admin/products', (req, reply) => {
    send(reply, productsScreen(catalog.listCategories(db), catalog.listProducts(db), ing.recipeCounts(db), allProductCosts(db), flashFrom(req.query)));
  });

  app.get<FlashQuery>('/admin/products/new', (req, reply) => {
    send(reply, productFormScreen(catalog.listCategories(db), catalog.nextSkus(db), null, null, flashFrom(req.query)));
  });

  app.get<IdParams & FlashQuery>('/admin/products/:id', (req, reply) => {
    const product = catalog.getProduct(db, Number(req.params.id));
    const lines = ing.getRecipe(db, product.id);
    const inRecipe = new Set(lines.map((l) => l.ingredient_id));
    const available = ing.listIngredients(db).filter((i) => i.active && !inRecipe.has(i.id));
    send(reply, productFormScreen(catalog.listCategories(db), catalog.nextSkus(db), product, { lines, available, cost: productCost(db, product.id), options: choiceOptions(db, product.id) }, flashFrom(req.query)));
  });

  /** Optional money field: empty → null, "2.50" → 250, nonsense → error */
  function optionalMoney(value: string | undefined, label: string): number | null {
    if (!value?.trim()) return null;
    const qepik = parseAzn(value);
    if (qepik === null) throw new UserError(`${label} is not a valid amount, for example 2.50.`);
    return qepik;
  }

  const productInput = (form: Form): catalog.ProductInput => ({
    name: form.name ?? '',
    categoryId: Number(form.category_id),
    price: parseAzn(form.price),
    sku: form.sku ?? '',
    trackStock: isOn(form.track_stock),
    active: isOn(form.active),
    unitCost: optionalMoney(form.unit_cost, 'Cost per piece'),
  });

  app.post<{ Body: Form }>('/admin/products', (req, reply) => {
    handleForm(reply, '/admin/products', () => {
      catalog.saveProduct(db, null, productInput(req.body));
      return `${req.body.name?.trim()} added`;
    }, '/admin/products/new');
  });

  app.post<IdParams & { Body: Form }>('/admin/products/:id', (req, reply) => {
    const id = Number(req.params.id);
    handleForm(reply, '/admin/products', () => {
      catalog.saveProduct(db, id, productInput(req.body));
      return `${req.body.name?.trim()} saved`;
    }, `/admin/products/${id}`);
  });

  app.post<{ Body: Form }>('/admin/categories', (req, reply) => {
    handleForm(reply, '/admin/products', () => {
      catalog.addCategory(db, req.body.name ?? '');
      return 'Category added';
    });
  });

  app.post<IdParams & { Body: Form }>('/admin/categories/:id', (req, reply) => {
    handleForm(reply, '/admin/products', () => {
      catalog.renameCategory(db, Number(req.params.id), req.body.name ?? '');
      return 'Category renamed';
    });
  });

  // ── Remove: deleted if never used, otherwise hidden (logic/remove.ts) ──
  app.post<IdParams>('/admin/categories/:id/remove', (req, reply) => {
    handleForm(reply, '/admin/products', () => remove.removedText('Category', remove.removeCategory(db, Number(req.params.id))));
  });

  app.post<IdParams>('/admin/products/:id/remove', (req, reply) => {
    const id = Number(req.params.id);
    const counted = all<{ track_stock: number }>(db, 'SELECT track_stock FROM products WHERE id = ?', id)[0]?.track_stock === 1;
    const list = counted ? '/admin/stock' : '/admin/products';
    handleForm(reply, list, () => remove.removedText(counted ? 'Item' : 'Product', remove.removeProduct(db, id)),
      counted ? `/admin/stock/${id}` : `/admin/products/${id}`);
  });

  app.post<IdParams>('/admin/ingredients/:id/remove', (req, reply) => {
    const id = Number(req.params.id);
    handleForm(reply, '/admin/ingredients', () => remove.removedText('Ingredient', remove.removeIngredient(db, id)), `/admin/ingredients/${id}`);
  });

  app.post<IdParams>('/admin/suppliers/:id/remove', (req, reply) => {
    const id = Number(req.params.id);
    handleForm(reply, '/admin/suppliers', () => remove.removedText('Supplier', remove.removeSupplier(db, id)), `/admin/suppliers/${id}`);
  });

  app.post<IdParams>('/admin/users/:id/remove', (req, reply) => {
    const id = Number(req.params.id);
    handleForm(reply, '/admin/users', () => remove.removedText('Person', remove.removeUser(db, id, req.user?.id ?? null)), `/admin/users/${id}`);
  });

  app.post<IdParams>('/admin/tables/:id/remove', (req, reply) => {
    handleForm(reply, '/admin/tables', () => remove.removedText('Table', remove.removeTable(db, Number(req.params.id))));
  });

  app.post<IdParams & { Body: Form }>('/admin/products/:id/recipe', (req, reply) => {
    const productId = Number(req.params.id);
    handleForm(reply, `/admin/products/${productId}`, () => {
      const qty = Number(req.body.qty);
      ing.setRecipeLine(db, productId, Number(req.body.ingredient_id), qty);
      return qty === 0 ? 'Removed from recipe' : 'Recipe saved';
    });
  });

  /** Lemonade: the guest chooses the syrups on the POS */
  app.post<IdParams & { Body: Form & { ingredient?: string | string[] } }>('/admin/products/:id/choices', (req, reply) => {
    const productId = Number(req.params.id);
    handleForm(reply, `/admin/products/${productId}`, () => {
      const count = Number(req.body.count);
      const picked = req.body.ingredient as string | string[] | undefined;
      saveChoices(db, productId, count, Number(req.body.qty), (Array.isArray(picked) ? picked : picked ? [picked] : []).map(Number));
      return count === 0 ? 'The guest chooses nothing now' : `The POS now asks for ${count} ${count === 1 ? 'syrup' : 'syrups'}`;
    });
  });

  // ── Ingredients ──
  app.get<FlashQuery>('/admin/ingredients', (req, reply) => {
    const list = suppliers.listSuppliers(db);
    const from = new Map<number, string[]>();
    for (const s of list) {
      for (const item of suppliers.supplierItems(db, s.id)) {
        if (item.kind === 'ingredient') from.set(item.id, [...(from.get(item.id) ?? []), s.name]);
      }
    }
    send(reply, ingredientsScreen(ing.listIngredients(db), ing.ingredientHistory(db), list.filter((s) => s.active), from, flashFrom(req.query)));
  });

  app.get<IdParams & FlashQuery>('/admin/ingredients/:id', (req, reply) => {
    const id = Number(req.params.id);
    send(reply, ingredientFormScreen(ing.getIngredient(db, id), suppliers.listSuppliers(db).filter((s) => s.active), suppliers.ingredientSuppliers(db, id), flashFrom(req.query)));
  });

  const lowLevelFrom = (value: string | undefined) => (value?.trim() ? Number(value) : 0);

  app.post<{ Body: Form }>('/admin/ingredients', (req, reply) => {
    handleForm(reply, '/admin/ingredients', () => {
      const id = ing.saveIngredient(db, null, {
        name: req.body.name ?? '', unit: req.body.unit ?? '', lowLevel: lowLevelFrom(req.body.low_level), active: true,
      });
      const supplierId = optionalId(req.body.supplier_id);
      if (supplierId) suppliers.addSupplierItem(db, supplierId, 'ingredient', id);
      return `${req.body.name?.trim()} added`;
    });
  });

  app.post<IdParams & { Body: Record<string, string | string[] | undefined> }>('/admin/ingredients/:id', (req, reply) => {
    const id = Number(req.params.id);
    const body = req.body as Form;
    const ids = ([] as string[]).concat(req.body.supplier_ids ?? []).map(Number).filter((n) => n > 0);
    handleForm(reply, '/admin/ingredients', () => {
      const cost = optionalMoney(body.cost, 'Purchase cost');
      ing.saveIngredient(db, id, {
        name: body.name ?? '', unit: '', lowLevel: lowLevelFrom(body.low_level), active: isOn(body.active),
        costPer1000: cost === null ? null : costFromInput(cost, ing.getIngredient(db, id).unit),
      });
      suppliers.setIngredientSuppliers(db, id, ids);
      return `${body.name?.trim()} saved`;
    }, `/admin/ingredients/${id}`);
  });

  app.post<IdParams & { Body: Form }>('/admin/ingredients/:id/stock', (req, reply) => {
    handleForm(reply, '/admin/ingredients', () => {
      const action = req.body.action as ing.IngredientAction;
      if (!['waste', 'count'].includes(action)) throw new UserError('Choose what happened.');
      ing.moveIngredient(db, Number(req.params.id), action, Number(req.body.qty), req.body.note ?? '');
      return 'Ingredient stock updated';
    });
  });

  // ── Stock ──
  app.get<FlashQuery>('/admin/stock', (req, reply) => {
    send(reply, stockScreen(stock.stockList(db), stock.stockHistory(db), flashFrom(req.query)));
  });

  const activeSuppliers = () => suppliers.listSuppliers(db).filter((s) => s.active).map((s) => ({ id: s.id, name: s.name }));
  const countedInput = (form: Form, startQty: number): stock.CountedItemInput => ({
    name: form.name ?? '',
    categoryId: Number(form.category_id),
    price: parseAzn(form.price),
    unitCost: optionalMoney(form.unit_cost, 'Cost per piece'),
    startQty,
    supplierIds: ([] as string[]).concat(form.supplier_ids ?? []).map(Number).filter((n) => n > 0),
    active: isOn(form.active),
  });

  /** ?supplier=3 (from that supplier's page): already ticked */
  app.get<{ Querystring: FlashQuery['Querystring'] & { supplier?: string } }>('/admin/stock/new', (req, reply) => {
    const from = optionalId(req.query.supplier);
    send(reply, countedNewScreen(catalog.listCategories(db), activeSuppliers(), from ? [from] : [], flashFrom(req.query)));
  });

  app.post<{ Body: Form }>('/admin/stock', (req, reply) => {
    handleForm(reply, '/admin/stock', () => {
      const start = (req.body.start_qty ?? '').trim();
      stock.saveCountedItem(db, null, { ...countedInput(req.body, start ? Number(start) : 0), active: true });
      return `${req.body.name?.trim()} added`;
    }, '/admin/stock/new');
  });

  app.get<IdParams & FlashQuery>('/admin/stock/:id', (req, reply) => {
    const id = Number(req.params.id);
    send(reply, countedItemScreen(catalog.getProduct(db, id), catalog.listCategories(db), activeSuppliers(),
      suppliers.productSuppliers(db, id), stock.stockHistory(db, 30, id), flashFrom(req.query)));
  });

  /** Count (action=count) or Waste (action=waste) of one item */
  app.post<IdParams & { Body: Form }>('/admin/stock/:id', (req, reply) => {
    const id = Number(req.params.id);
    handleForm(reply, `/admin/stock/${id}`, () => {
      const action = req.body.action as stock.StockAction;
      if (!['waste', 'count'].includes(action)) throw new UserError('Choose what happened.');
      const qty = Number((req.body.qty ?? '').trim() || NaN);
      stock.moveStock(db, id, action, qty, req.body.note ?? '');
      return action === 'count' ? 'Count saved' : 'Written off';
    });
  });

  app.post<IdParams & { Body: Form }>('/admin/stock/:id/details', (req, reply) => {
    const id = Number(req.params.id);
    handleForm(reply, `/admin/stock/${id}`, () => {
      stock.saveCountedItem(db, id, countedInput(req.body, 0));
      return 'Saved';
    });
  });

  // ── Tables ──
  app.get<FlashQuery>('/admin/tables', (req, reply) => {
    send(reply, tablesAdminScreen(tablesAdmin.listAllTables(db), tablesAdmin.listAreas(db), flashFrom(req.query)));
  });

  app.post<{ Body: Form }>('/admin/table-areas', (req, reply) => {
    handleForm(reply, '/admin/tables', () => {
      tablesAdmin.addArea(db, req.body.name ?? '');
      return `${req.body.name?.trim()} added`;
    });
  });

  app.post<IdParams & { Body: Form }>('/admin/table-areas/:id', (req, reply) => {
    handleForm(reply, '/admin/tables', () => {
      tablesAdmin.renameArea(db, Number(req.params.id), req.body.name ?? '');
      return 'Area saved';
    });
  });

  app.post<IdParams>('/admin/table-areas/:id/remove', (req, reply) => {
    handleForm(reply, '/admin/tables', () => {
      tablesAdmin.removeArea(db, Number(req.params.id));
      return 'Area removed';
    });
  });

  app.post<{ Body: Form }>('/admin/tables', (req, reply) => {
    handleForm(reply, '/admin/tables', () => {
      tablesAdmin.addTable(db, req.body.name ?? '', req.body.kind ?? 'dine_in');
      return `${req.body.name?.trim()} added`;
    });
  });

  app.post<IdParams & { Body: Form }>('/admin/tables/:id', (req, reply) => {
    handleForm(reply, '/admin/tables', () => {
      tablesAdmin.updateTable(db, Number(req.params.id), req.body.name ?? '', isOn(req.body.active), req.body.kind);
      return 'Table saved';
    });
  });

  // ── Staff use ──
  app.get<{ Querystring: { month?: string } }>('/admin/staff', (req, reply) => {
    const thisMonth = reports.currentMonth();
    const asked = /^\d{4}-\d{2}$/.test(req.query.month ?? '') ? req.query.month! : thisMonth;
    const month = asked > thisMonth ? thisMonth : asked;
    send(reply, staffScreen({
      ...reports.staffUsage(db, month),
      ingredients: reports.staffIngredientUsage(db, month),
      days: reports.staffDays(db, month),
      previousMonth: reports.shiftMonth(month, -1),
      nextMonth: reports.shiftMonth(month, 1),
      isCurrentMonth: month === thisMonth,
    }));
  });

  // ── Change log ──
  app.get<{ Querystring: { date?: string; user?: string } }>('/admin/log', (req, reply) => {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date ?? '') ? req.query.date! : '';
    const userId = Number(req.query.user) > 0 ? Number(req.query.user) : null;
    send(reply, logScreen({
      lines: audit.listChanges(db, { date: date || undefined, userId: userId ?? undefined }),
      people: all<{ id: number; name: string }>(db, 'SELECT id, name FROM users ORDER BY active DESC, name'),
      date, userId, today: businessDate(),
    }));
  });

  // ── Usage & stock history ──
  app.get<{ Querystring: { month?: string; date?: string } }>('/admin/usage', (req, reply) => {
    const today = businessDate();
    const thisMonth = reports.currentMonth();
    const asked = /^\d{4}-\d{2}$/.test(req.query.month ?? '') ? req.query.month! : thisMonth;
    const month = asked > thisMonth ? thisMonth : asked;
    const isCurrentMonth = month === thisMonth;
    const lastOfMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
    const dayBefore = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 0)).toISOString().slice(0, 10);
    const end = isCurrentMonth ? today : lastOfMonth;
    const wanted = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date ?? '') ? req.query.date! : end;
    const date = wanted > today ? today : wanted;
    const value = (day: string) => usage.stockOnDay(db, day).reduce((t, r) => t + r.value, 0);
    send(reply, usageScreen({
      month, isCurrentMonth, today, date,
      previousMonth: reports.shiftMonth(month, -1),
      nextMonth: reports.shiftMonth(month, 1),
      rows: usage.usageInMonth(db, month),
      valueAtStart: value(dayBefore),
      valueAtEnd: value(end),
      stock: usage.stockOnDay(db, date),
    }));
  });

  // ── Period report ──
  app.get<{ Querystring: { from?: string; to?: string } }>('/admin/period', (req, reply) => {
    const thisMonth = reports.currentMonth();
    const valid = (m: string | undefined) => (/^\d{4}-\d{2}$/.test(m ?? '') && m! <= thisMonth ? m! : null);
    let to = valid(req.query.to) ?? thisMonth;
    let from = valid(req.query.from) ?? reports.shiftMonth(to, -2);
    if (from > to) [from, to] = [to, from];
    if (from < reports.shiftMonth(to, -35)) from = reports.shiftMonth(to, -35);   // at most 3 years
    send(reply, periodScreen({
      report: reports.periodReport(db, from, to),
      thisMonth,
      quick: [
        { label: 'Last 3 months', from: reports.shiftMonth(thisMonth, -2) },
        { label: 'Last 6 months', from: reports.shiftMonth(thisMonth, -5) },
        { label: 'Last 12 months', from: reports.shiftMonth(thisMonth, -11) },
        { label: 'This year', from: `${thisMonth.slice(0, 4)}-01` },
      ],
    }));
  });

  // ── Cash & bank ──
  app.get<{ Querystring: { month?: string; check?: string; actual?: string; date?: string; saved?: string; error?: string } }>('/admin/cash', (req, reply) => {
    const today = businessDate();
    const thisMonth = reports.currentMonth();
    const asked = /^\d{4}-\d{2}$/.test(req.query.month ?? '') ? req.query.month! : thisMonth;
    const month = asked > thisMonth ? thisMonth : asked;
    const isCurrentMonth = month === thisMonth;
    const first = `${month}-01`;
    const dayBefore = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 0)).toISOString().slice(0, 10);
    const end = isCurrentMonth ? today : new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
    // "Check" a count: nothing is written, the screen shows the difference and likely mistakes
    let check = null;
    const account = req.query.check;
    const actual = parseAzn(req.query.actual);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date ?? '') && req.query.date! <= today ? req.query.date! : today;
    if ((account === 'cash' || account === 'bank') && actual !== null) {
      check = { account, actual, date, ...cashbank.checkCount(db, account, actual, date) } as const;
    }
    send(reply, cashScreen({
      month, isCurrentMonth, today,
      previousMonth: reports.shiftMonth(month, -1),
      nextMonth: reports.shiftMonth(month, 1),
      cashNow: cashbank.balanceAt(db, 'cash', today),
      bankNow: cashbank.balanceAt(db, 'bank', today),
      cashFlows: cashbank.flows(db, 'cash', first, end),
      bankFlows: cashbank.flows(db, 'bank', first, end),
      cashStart: cashbank.balanceAt(db, 'cash', dayBefore),
      bankStart: cashbank.balanceAt(db, 'bank', dayBefore),
      cashEnd: cashbank.balanceAt(db, 'cash', end),
      bankEnd: cashbank.balanceAt(db, 'bank', end),
      moves: cashbank.movesInMonth(db, month),
      check,
    }, flashFrom(req.query)));
  });

  app.post<{ Body: Form }>('/admin/cash/count', (req, reply) => {
    handleForm(reply, '/admin/cash', () => {
      const diff = cashbank.recordCount(db, req.body.account ?? '', parseAzn(req.body.actual), req.body.date ?? '', req.user?.id ?? null);
      return diff === 0 ? 'It matches — nothing to write' : `Count difference ${diff > 0 ? '+' : '−'}${azn(Math.abs(diff))} written down`;
    });
  });

  app.post<{ Body: Form }>('/admin/cash/transfer', (req, reply) => {
    handleForm(reply, '/admin/cash', () => {
      const amount = parseAzn(req.body.amount);
      cashbank.transfer(db, req.body.from ?? '', amount, req.body.date ?? '', req.body.note ?? '', req.user?.id ?? null);
      return `${azn(amount ?? 0)} moved ${req.body.from === 'cash' ? 'cash → bank' : 'bank → cash'}`;
    });
  });

  app.post<{ Body: Form }>('/admin/cash/owner', (req, reply) => {
    handleForm(reply, '/admin/cash', () => {
      const amount = parseAzn(req.body.amount);
      cashbank.ownerMove(db, req.body.account ?? '', req.body.direction ?? '', amount, req.body.date ?? '', req.body.note ?? '', req.user?.id ?? null);
      return `Owner ${req.body.direction === 'in' ? 'put in' : 'took out'} ${azn(amount ?? 0)}`;
    });
  });

  app.post<IdParams>('/admin/cash/:id/remove', (req, reply) => {
    handleForm(reply, '/admin/cash', () => {
      cashbank.removeMove(db, Number(req.params.id));
      return 'Removed';
    });
  });

  // ── Shifts ──
  app.get<FlashQuery>('/admin/shifts', (req, reply) => {
    const totals = new Map(all<{ shift_id: number; revenue: number; orders: number }>(db, `
      SELECT shift_id, sum(total) AS revenue, count(*) AS orders FROM orders
      WHERE status = 'paid' AND shift_id IS NOT NULL GROUP BY shift_id`).map((r) => [r.shift_id, r]));
    const list = shiftsLogic.listShifts(db).map((s) => ({ ...s, revenue: totals.get(s.id)?.revenue ?? 0, orders: totals.get(s.id)?.orders ?? 0 }));
    send(reply, shiftsScreen(list, settingsLogic.getSettings(db).printReports, flashFrom(req.query)));
  });

  app.get<{ Querystring: { month?: string } }>('/admin/shifts/cash', (req, reply) => {
    const month = monthFrom(req.query.month);
    send(reply, drawerScreen(shiftsLogic.drawerHistory(db, month), {
      month, previousMonth: reports.shiftMonth(month, -1), nextMonth: reports.shiftMonth(month, 1), isCurrentMonth: month === reports.currentMonth(),
    }));
  });

  app.get<IdParams & FlashQuery>('/admin/shifts/:id', (req, reply) => {
    const z = shiftsLogic.shiftSummary(db, Number(req.params.id));
    send(reply, shiftDetailScreen(z, expenses.shiftCashOuts(db, z.shift.id), reports.ordersInShift(db, z.shift.id), settingsLogic.getSettings(db).printReports, flashFrom(req.query)));
  });

  /** A cash out nobody wrote down, added to its closed shift */
  app.get<IdParams & FlashQuery>('/admin/shifts/:id/cash-out', (req, reply) => {
    const shift = shiftsLogic.getShift(db, Number(req.params.id));
    if (!shift.closed_at) return reply.redirect(`/admin/shifts/${shift.id}`, 303);
    return send(reply, forgottenCashOutScreen(shift, {
      choices: expenses.expenseChoices(db), people: expenses.salaryPeople(db), suppliers: expenses.payableSuppliers(db),
    }, flashFrom(req.query)));
  });

  app.post<IdParams & { Body: Form }>('/admin/shifts/:id/cash-out', (req, reply) => {
    const id = Number(req.params.id);
    handleForm(reply, `/admin/shifts/${id}`, () => {
      const e = expenses.getExpense(db, expenses.addForgottenCashOut(db, id, req.user?.id ?? null,
        parseAzn(req.body.amount), req.body.category ?? '', req.body.note ?? '', req.body.payee ?? ''));
      return `Cash out ${azn(e.amount)} added to the shift · ${expenses.expenseText(e)}`;
    }, `/admin/shifts/${id}/cash-out`);
  });

  app.post<{ Params: { id: string; expenseId: string } }>('/admin/shifts/:id/cash-out/:expenseId/remove', (req, reply) => {
    const id = Number(req.params.id);
    handleForm(reply, `/admin/shifts/${id}`, () => {
      const e = expenses.removeExpense(db, Number(req.params.expenseId), id);
      return `Cash out ${azn(e.amount)} removed · ${expenses.expenseText(e)}`;
    });
  });

  /** A whole working day on paper: all its shifts together */
  app.post<{ Params: { date: string } }>('/admin/shifts/day/:date/print', (req, reply) => {
    handleForm(reply, '/admin/shifts', () => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(req.params.date)) throw new UserError('Choose a date.');
      printing.printDayReport(db, req.params.date);
      return 'Day report sent to the printer';
    });
  });

  /** Z for a closed shift, X for the open one. Back to where the button was. */
  app.post<IdParams & { Querystring: { from?: string } }>('/admin/shifts/:id/print', (req, reply) => {
    const id = Number(req.params.id);
    const back = req.headers.referer?.includes(`/admin/shifts/${id}`) ? `/admin/shifts/${id}` : '/admin/shifts';
    handleForm(reply, back, () => {
      const kind = shiftsLogic.getShift(db, id).closed_at ? 'Z' : 'X';
      printing.printShiftReport(db, kind, id);
      return `${kind} report sent to the printer`;
    });
  });

  // ── Expenses ──
  /** "?month=2026-11", never after this month */
  const monthFrom = (value: string | undefined) => {
    const thisMonth = reports.currentMonth();
    const asked = /^\d{4}-\d{2}$/.test(value ?? '') ? value! : thisMonth;
    return asked > thisMonth ? thisMonth : asked;
  };

  app.get<{ Querystring: { month?: string; saved?: string; error?: string } }>('/admin/expenses', (req, reply) => {
    // Expenses can also show next month (to pay rent or a salary ahead)
    const nextOfNow = reports.shiftMonth(reports.currentMonth(), 1);
    const month = req.query.month === nextOfNow ? nextOfNow : monthFrom(req.query.month);
    send(reply, expensesScreen({
      money: expenses.monthMoney(db, month),
      list: expenses.expensesInMonth(db, month),
      payroll: payroll.payrollForMonth(db, month),
      lastMonthUnpaid: month === reports.currentMonth()
        ? payroll.payrollForMonth(db, reports.shiftMonth(month, -1)).filter((p) => p.left > 0)
        : [],
      choices: expenses.expenseChoices(db),
      types: expenses.listExpenseTypes(db),
      today: businessDate(),
      previousMonth: reports.shiftMonth(month, -1),
      nextMonth: reports.shiftMonth(month, 1),
      isCurrentMonth: month === reports.currentMonth(),
      canGoNext: month < nextOfNow,
    }, flashFrom(req.query)));
  });

  app.post<{ Body: Form }>('/admin/expenses', (req, reply) => {
    handleForm(reply, '/admin/expenses', () => {
      const amount = parseAzn(req.body.amount);
      const category = req.body.category ?? '';
      if (!expenses.isExpenseChoice(db, category)) throw new UserError('Choose what the money was for.');
      expenses.addExpense(db, {
        date: req.body.date ?? '', amount, category, note: req.body.note ?? '', paidFrom: req.body.paid_from ?? '',
      }, req.user?.id ?? null);
      return `Expense ${azn(amount ?? 0)} added`;
    });
  });

  /** After paying from an earlier month's page, go back to that month */
  const backToMonth = (month: string | undefined) => (/^\d{4}-\d{2}$/.test(month ?? '') ? `/admin/expenses?month=${month}` : '/admin/expenses');

  // ── Your own expense types ──
  app.post<{ Body: Form }>('/admin/expense-types', (req, reply) => {
    handleForm(reply, '/admin/expenses', () => {
      expenses.addExpenseType(db, req.body.name ?? '');
      return `Type “${(req.body.name ?? '').trim()}” added`;
    });
  });

  app.post<IdParams>('/admin/expense-types/:id/remove', (req, reply) => {
    handleForm(reply, '/admin/expenses', () => {
      expenses.removeExpenseType(db, Number(req.params.id));
      return 'Type removed';
    });
  });

  // ── Monthly payments: salaries and bills (on the Expenses page) ──
  app.post<{ Body: Form }>('/admin/salaries', (req, reply) => {
    handleForm(reply, '/admin/expenses', () => {
      payroll.savePerson(db, null, req.body.name ?? '', parseAzn(req.body.monthly), req.body.kind === 'bill' ? 'bill' : 'salary');
      return `${(req.body.name ?? '').trim()} added`;
    });
  });

  app.post<IdParams & { Body: Form }>('/admin/salaries/:id', (req, reply) => {
    handleForm(reply, '/admin/expenses', () => {
      payroll.savePerson(db, Number(req.params.id), req.body.name ?? '', parseAzn(req.body.monthly));
      return 'Saved';
    });
  });

  app.post<IdParams>('/admin/salaries/:id/remove', (req, reply) => {
    handleForm(reply, '/admin/expenses', () => payroll.removePerson(db, Number(req.params.id)) === 'deleted'
      ? 'Deleted'
      : 'Ends after this month — this month is still to pay');
  });

  app.post<IdParams & { Body: Form }>('/admin/salaries/:id/pay', (req, reply) => {
    handleForm(reply, backToMonth(req.body.back), () => {
      const amount = parseAzn(req.body.amount);
      const date = req.body.date || businessDate();
      payroll.paySalary(db, Number(req.params.id), amount, req.body.paid_from ?? '', date, '', req.user?.id ?? null);
      return `${azn(amount ?? 0)} paid on ${date.slice(8, 10)}.${date.slice(5, 7)}`;
    });
  });

  /** Delete from the Expenses list or from a supplier's history — back to that page. */
  app.post<IdParams>('/admin/expenses/:id/switch', (req, reply) => {
    const back = req.headers.referer?.match(/\/admin\/(suppliers\/\d+|expenses\?month=\d{4}-\d{2})/)?.[0] ?? '/admin/expenses';
    handleForm(reply, back, () => `Now paid by ${expenses.switchPaidFrom(db, Number(req.params.id)) === 'bank' ? 'bank' : 'cash'}`);
  });

  app.post<IdParams>('/admin/expenses/:id/remove', (req, reply) => {
    const back = req.headers.referer?.match(/\/admin\/suppliers\/\d+/)?.[0] ?? '/admin/expenses';
    handleForm(reply, back, () => {
      const e = expenses.removeExpense(db, Number(req.params.id));
      return `Expense ${azn(e.amount)} deleted · ${expenses.expenseText(e)}`;
    });
  });

  // ── Monthly report ──
  app.get<{ Querystring: { month?: string } }>('/admin/month', (req, reply) => {
    const month = monthFrom(req.query.month);
    send(reply, monthReportScreen({
      report: reports.monthReport(db, month),
      stockValue: reports.stockValue(db),
      money: expenses.monthMoney(db, month),
      previousMonth: reports.shiftMonth(month, -1),
      nextMonth: reports.shiftMonth(month, 1),
      isCurrentMonth: month === reports.currentMonth(),
      today: businessDate(),
    }));
  });

  // ── Suppliers ──
  app.get<FlashQuery>('/admin/suppliers', (req, reply) => {
    const list = suppliers.listSuppliers(db).map((s) => ({ ...s, brings: suppliers.supplierItems(db, s.id).map((i) => i.name).join(', ') }));
    send(reply, suppliersScreen(list, suppliers.allItems(db), flashFrom(req.query)));
  });

  app.get<IdParams & FlashQuery>('/admin/suppliers/:id', (req, reply) => {
    const id = Number(req.params.id);
    send(reply, supplierScreen({
      supplier: suppliers.getSupplier(db, id),
      items: suppliers.supplierItems(db, id),
      lastPaid: suppliers.lastPaidFrom(db, id),
      history: suppliers.supplierHistory(db, id),
      today: businessDate(),
    }, flashFrom(req.query)));
  });

  app.post<{ Body: Form }>('/admin/suppliers', (req, reply) => {
    handleForm(reply, '/admin/suppliers', () => {
      tx(db, () => {
        const id = suppliers.saveSupplier(db, null, { name: req.body.name ?? '', phone: req.body.phone ?? '', note: req.body.note ?? '', active: true });
        suppliers.setSupplierItems(db, id, ([] as string[]).concat(req.body.items ?? []));
      });
      return `${req.body.name?.trim()} added`;
    });
  });

  app.post<IdParams & { Body: Form }>('/admin/suppliers/:id', (req, reply) => {
    const id = Number(req.params.id);
    handleForm(reply, `/admin/suppliers/${id}`, () => {
      suppliers.saveSupplier(db, id, { name: req.body.name ?? '', phone: req.body.phone ?? '', note: req.body.note ?? '', active: isOn(req.body.active) });
      return 'Supplier saved';
    });
  });

  /** Order form: take_ingredient_12 (ticked) + qty_ingredient_12 / price_ingredient_12 …; paid_from '' = not paid */
  app.post<IdParams & { Body: Form }>('/admin/suppliers/:id/delivery', (req, reply) => {
    const id = Number(req.params.id);
    handleForm(reply, `/admin/suppliers/${id}`, () => {
      const items = new Map(suppliers.supplierItems(db, id).map((i) => [`${i.kind}_${i.id}`, i]));
      const lines: suppliers.DeliveryLine[] = [];
      for (const [key, item] of items) {
        const qty = qtyFromDelivery(req.body[`qty_${key}`], item.unit);
        if (qty === null) throw new UserError(`${item.name}: quantity is not a number.`);
        if (!isOn(req.body[`take_${key}`])) continue;
        if (qty === 0) throw new UserError(`${item.name} is ticked, but how much came is empty. Nothing was saved.`);
        lines.push({ kind: item.kind, id: item.id, qty, price: optionalMoney(req.body[`price_${key}`], `${item.name} price`) });
      }
      const paidFrom = req.body.paid_from ?? '';
      suppliers.receiveDelivery(db, id, {
        lines, other: optionalMoney(req.body.other, 'Other goods'), note: req.body.note ?? '', date: req.body.date ?? '',
        paidNow: null, paidInFull: paidFrom !== '', paidFrom,
      }, req.user?.id ?? null);
      // say what went up, so it is clear the stock moved: "Milk +12 L"
      const names = lines.map((l) => { const i = items.get(`${l.kind}_${l.id}`)!; return `${i.name} +${formatQty(l.qty, i.unit)}`; });
      const added = names.length ? `Added to stock: ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}` : 'Saved · nothing added to stock';
      const total = lines.reduce((sum, l) => sum + (l.price ?? 0), 0) + (optionalMoney(req.body.other, 'Other goods') ?? 0);
      if (total === 0) return `${added} · no price, so we owe nothing for it`;
      return `${added} · ${paidFrom ? `paid (${paidFrom === 'bank' ? 'bank' : 'cash'})` : 'not paid yet'}`;
    });
  });

  /** New item: makes an ingredient and puts it on this supplier's list */
  app.get<IdParams & FlashQuery>('/admin/suppliers/:id/new-item', (req, reply) => {
    send(reply, supplierNewItemScreen(suppliers.getSupplier(db, Number(req.params.id)), flashFrom(req.query)));
  });

  app.post<IdParams & { Body: Form }>('/admin/suppliers/:id/new-item', (req, reply) => {
    const id = Number(req.params.id);
    handleForm(reply, `/admin/suppliers/${id}`, () => {
      suppliers.addNewItem(db, id, { name: req.body.name ?? '', unit: req.body.unit ?? '', lowLevel: lowLevelFrom(req.body.low_level) });
      return `${req.body.name?.trim()} added`;
    }, `/admin/suppliers/${id}/new-item`);
  });

  /** "What they bring": all ingredients and counted items as tick boxes */
  app.get<IdParams & FlashQuery>('/admin/suppliers/:id/items', (req, reply) => {
    const id = Number(req.params.id);
    send(reply, supplierItemsScreen(suppliers.getSupplier(db, id), suppliers.allItems(db), suppliers.supplierItems(db, id), flashFrom(req.query)));
  });

  app.post<IdParams & { Body: Form }>('/admin/suppliers/:id/items', (req, reply) => {
    const id = Number(req.params.id);
    handleForm(reply, `/admin/suppliers/${id}`, () => {
      suppliers.setSupplierItems(db, id, ([] as string[]).concat(req.body.items ?? []));
      return 'Their items saved';
    }, `/admin/suppliers/${id}/items`);
  });

  app.post<IdParams & { Body: Form }>('/admin/suppliers/:id/pay', (req, reply) => {
    const id = Number(req.params.id);
    handleForm(reply, `/admin/suppliers/${id}`, () => {
      const amount = parseAzn(req.body.amount);
      suppliers.paySupplier(db, id, amount, req.body.paid_from ?? '', req.body.note ?? '', req.body.date ?? '', req.user?.id ?? null);
      return `Payment ${azn(amount ?? 0)} recorded`;
    });
  });

  app.post<IdParams>('/admin/suppliers/delivery/:id/remove', (req, reply) => {
    const back = req.headers.referer?.match(/\/admin\/suppliers\/\d+/)?.[0] ?? '/admin/suppliers';
    handleForm(reply, back, () => {
      suppliers.removeDelivery(db, Number(req.params.id));
      return 'Delivery deleted · stock taken back';
    });
  });

  // ── Settings ──
  app.get<FlashQuery>('/admin/settings', (req, reply) => {
    const s = settingsLogic.getSettings(db);
    const jobs = printing.listJobs(db).map((j) => ({ ...j, lines: JSON.parse(j.body) as Line[] }));
    send(reply, settingsScreen(s, jobs, backupStatus(), diskStatus(), flashFrom(req.query)));
  });

  app.post<{ Body: Record<string, string | string[] | undefined> }>('/admin/settings', (req, reply) => {
    // a checkbox sends "off" (hidden field) and, when ticked, also "on"
    const last = (v: string | string[] | undefined) => (Array.isArray(v) ? v[v.length - 1] : v);
    const b = req.body;
    handleForm(reply, '/admin/settings', () => {
      settingsLogic.saveSettings(db, {
        printBar: last(b.printBar) === 'on',
        printReceipt: last(b.printReceipt) === 'on',
        printLogo: last(b.printLogo) === 'on',
        printReports: last(b.printReports) === 'on',
        receiptPrinterMode: last(b.receiptPrinterMode) as settingsLogic.PrinterMode,
        receiptPrinterTarget: (last(b.receiptPrinterTarget) ?? '').trim(),
        barPrinterMode: last(b.barPrinterMode) as settingsLogic.Settings['barPrinterMode'],
        barPrinterTarget: (last(b.barPrinterTarget) ?? '').trim(),
        paperChars: last(b.paperChars) === '32' ? 32 : 48,
        plainLetters: last(b.plainLetters) === 'on',
        receiptHeader: (last(b.receiptHeader) ?? '').replace(/\r/g, '').trim(),
        receiptFooter: (last(b.receiptFooter) ?? '').replace(/\r/g, '').trim(),
      });
      return 'Settings saved';
    });
  });

  /** Language of the POS and the ERP: from the next page on, everywhere */
  app.post<{ Body: Form }>('/admin/settings/language', (req, reply) => {
    handleForm(reply, '/admin/settings', () => {
      settingsLogic.saveSettings(db, { language: req.body.language as settingsLogic.Settings['language'] });
      return 'Language saved';
    });
  });

  /** Menu: the ticked items are shown, the rest hidden */
  app.post<{ Body: Record<string, string | string[] | undefined> }>('/admin/settings/menu', (req, reply) => {
    handleForm(reply, '/admin/settings', () => {
      const shown = new Set([req.body.show ?? []].flat());
      const hidden = MENU.flatMap((g) => g.items.map((i) => i.id)).filter((id) => !shown.has(id) && !ALWAYS_SHOWN.includes(id));
      settingsLogic.saveSettings(db, { hiddenMenu: hidden.join(',') });
      setHiddenMenu(hidden.join(','));
      return hidden.length ? `Menu saved · ${hidden.length} hidden` : 'Menu saved · everything shown';
    });
  });

  app.post('/admin/settings/test', (req, reply) => {
    handleForm(reply, '/admin/settings', () => { printing.printTestPage(db); return 'Test page sent'; });
  });

  app.post('/admin/settings/close-pos', (req, reply) => {
    handleForm(reply, '/admin/settings', () => { closeKiosk(); return 'POS screen closed · the "Passengers POS" icon on the desktop opens it again'; });
  });

  app.post('/admin/settings/retry', (req, reply) => {
    handleForm(reply, '/admin/settings', () => { printing.retry(db); return 'Failed prints sent again'; });
  });

  // ── Users ──
  app.get<FlashQuery>('/admin/users', (req, reply) => {
    send(reply, usersScreen(auth.listUsers(db), flashFrom(req.query)));
  });

  app.get<IdParams & FlashQuery>('/admin/users/:id', (req, reply) => {
    send(reply, userFormScreen(auth.getUser(db, Number(req.params.id)), flashFrom(req.query)));
  });

  app.post<{ Body: Form }>('/admin/users', (req, reply) => {
    handleForm(reply, '/admin/users', () => {
      auth.saveUser(db, null, { name: req.body.name ?? '', role: req.body.role ?? '', pin: req.body.pin ?? '', active: true });
      return `${req.body.name?.trim()} added`;
    });
  });

  app.post<IdParams & { Body: Form }>('/admin/users/:id', (req, reply) => {
    const id = Number(req.params.id);
    handleForm(reply, '/admin/users', () => {
      auth.saveUser(db, id, { name: req.body.name ?? '', role: req.body.role ?? '', pin: req.body.pin ?? '', active: isOn(req.body.active), getsSalary: isOn(req.body.gets_salary) });
      return `${req.body.name?.trim()} saved`;
    }, `/admin/users/${id}`);
  });

  // old address → new one
  app.get('/reports/staff', (req, reply) => reply.redirect('/admin/staff'));
}
