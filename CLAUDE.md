# Passengers POS

Passengers Coffee (Bakı) üçün kassa + ERP. Köhnə PC-də (i5 2-ci nəsil, 4–8 GB, HDD), Linux + Chromium kiosk rejimində, internetsiz işləyir.

- Stack: Node 24 + **TypeScript** (Node `.ts` fayllarını birbaşa işlədir, build yoxdur), Fastify, `node:sqlite`, server-rendered HTML (`src/screens/html.ts`) + htmx 2.
- TS qaydası: yalnız silinə bilən sintaksis (`enum`, `namespace`, constructor parameter properties YOX), importlar `.ts` uzantısı ilə. Dəyişiklikdən sonra `npm run check` və `npm test` keçməlidir.
- Quruluş: `routes/` (ünvan) → `logic/` (qayda, HTML-siz) → `screens/` (HTML). Kassa: `/pos` (`routes/pos.ts`, `screens/*.ts`). ERP: `/admin` (`routes/admin.ts`, `screens/admin/*.ts`) — ERP formları adi POST + 303 redirect + `?saved=`/`?error=` bildirişi ilə işləyir.
- Stok yalnız hərəkət cədvəli ilə dəyişir: ədədlə sayılan məhsullar `stock_moves` (`logic/stock.ts`), xammal `ingredient_moves` (`logic/ingredients.ts`). Sifariş bağlananda (`paid` və ya `staff`) hər ikisi `orders.takeFromStock()`-da azalır; xammal reseptə görə (`recipe_items`), vahidlər g/ml/pcs tam ədəd. Xammal satışı bloklamır (mənfiyə düşə bilər), ədədlə sayılan məhsul bloklayır.
- Waste (xarab) hərəkətində `cost` = itirilən dəyər (cari orta qiymətlə). Gündəlik yekun (`reports.dailyResults`) = satış − maya dəyəri − waste; Staff xərci ayrıca göstərilir, yekuna daxil deyil.
- Maya dəyəri (`logic/costs.ts`): xammal `cost_per_1000` (qəpik / 1000 vahid), sayılan məhsul `unit_cost` (qəpik / ədəd). "Received" + ödənilən məbləğ → çəkili orta. Sifariş bağlananda `order_items.unit_cost` dondurulur; mənfəət hesabatları yalnız bu dondurulmuş dəyərdən və yalnız `paid` çeklərdən hesablanır. Məhsul silinmir, `active = 0` edilir. Qovluq xəritəsi README.md-dədir. Hər faylın başında sadə ingilis dilində nə etdiyi yazılır — istifadəçi proqramçı deyil, kodu oxuyub anlamaq istəyir.
- UI: hər ekran üçün `passengers-ui` skill-ini (`.claude/skills/passengers-ui/`) izlə. `public/css/tokens.css` skill-dəki `tokens.css` ilə eyni qalmalıdır.
- Pul həmişə qəpiklə INTEGER (`src/logic/money.ts`, tip `Qepik`). Float yoxdur.
- Hər yazma `tx()` içində (`src/database/db.ts`), sorğular `one/all/run` köməkçiləri ilə. Sxem dəyişikliyi yalnız yeni `src/database/migrations/NNN_*.sql` faylı ilə.
- Giriş və smena: hər sorğu `routes/guards.ts`-dən keçir (`req.user`); ERP yalnız `role = 'admin'`. PIN `logic/auth.ts`-də scrypt hash. Satış yalnız açıq smenada (`logic/shifts.ts`, `orders.createOrder`); POS ekranları `PosContext {user, shift}` alır. Testlərdə `tests/helpers.ts → testDb()` açıq smenalı baza verir.
- Çap: heç vaxt birbaşa printerə yazılmır — `printing.enqueue()` (satışın tranzaksiyası içində), server hər saniyə `processQueue()` ilə göndərir; xəta satışı bloklamır. Çek mətni `logic/tickets.ts` (ASCII-yə çevrilir). Hər çap növü `settings` ilə açılıb-bağlanır. Z avtomatik çap olunmur.
- Smena: açıq sifarişlər yeni smena açılanda ona keçir (`openShift`); `handOver()` = bağla + növbəti şəxs üçün aç (sayılan pul başlanğıc olur). `tx()` iç-içə çağırıla bilər (xarici tranzaksiyaya qoşulur).
- Xərclər (`logic/expenses.ts`): `expenses` cədvəli, `paid_from` = `drawer` (açıq smenaya bağlı, `shiftSummary.expectedCash`-dan çıxılır) və ya `other`. POS "Cash out" = `cashOut()`. Tədarikçi (`logic/suppliers.ts`): `supplier_items` = nə gətirir (xammal və ya sayılan məhsul); `receiveDelivery()` stoku (`bill_id` ilə) və borcu (`supplier_bills`) artırır; ödəniş = `category = 'suppliers'` xərci. ERP xərci `paid_from` = `cash`/`bank`, `drawer` yalnız POS Cash out. Mal qəbulu yalnız tədarikçi üzərindən; xammal/sayılan məhsul formlarında yalnız Counted/Waste (sayım fərqinin dəyəri `cost`-a yazılır, mənfəətə daxil deyil). Ayın gələn/gedən pulu `monthMoney()`, aylıq hesabat `reports.monthReport()` (`/admin/month`) (gələn = yalnız `paid` satış). Xərclər gündəlik mənfəət/zərərə (`dailyResults`) QATILMIR.
- HTTP başlığına (HX-Trigger) mətn yalnız `headerJson()` ilə (ASCII escape).
- Dil: ekranlardakı mətnlər, kod comment-ləri və git commit mesajları **ingiliscədir**. README.md və bu fayl Azərbaycan dilindədir (istifadəçi üçün).
- Satış masa üzərindən gedir: hər masada ən çox bir açıq sifariş (`src/logic/orders.ts`). Xüsusi masalar: Takeaway, Staff (ödənişsiz, anbardan düşür, gəlirə yazılmır).
- **Staff qaydası**: gəlir, satış, mənfəət, orta çek və s. YALNIZ `orders.status = 'paid'` üzrə hesablanır. `status = 'staff'` heç bir maliyyə göstəricisinə daxil edilmir; yalnız stoku azaldır (`stock_moves.reason = 'staff'`) və `/admin/staff` aylıq hesabatında görünür (`src/logic/reports.ts`).
- Front-end: HTML `src/screens/*.ts`-də (hər ekran ayrı fayl), CSS `public/css/`, brauzer JS `public/js/pos.js` (build olmadığı üçün JS qalır).
- Xarici şəbəkə sorğusu yoxdur (CDN, font) — hər şey `public/` və ya `node_modules`-dan `/vendor/`.

Əmrlər: `npm run dev` · `npm test` · `npm run check` · `npm run seed` · `npm run backup` · `npm run restore -- <fayl> <çıxış.db>`
