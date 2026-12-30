# Passengers POS

Passengers Coffee üçün kassa və ERP proqramı. Bir kompüterdə, internetsiz işləyir.

## İşə salmaq

```bash
npm install        # ilk dəfə: lazımi paketləri yükləyir
npm run seed       # ilk dəfə: nümunə menyu və masalar
npm run dev        # proqramı açır → http://localhost:8000
```

| Əmr | Nə edir |
|---|---|
| `npm run dev` | Proqramı açır. Kod dəyişəndə özü yenidən başlayır. Kassa: `/pos`, ERP: `/admin` |
| `npm start` | Proqramı açır (kassa kompüterində belə işləyir). |
| `npm test` | Sifariş qaydalarını yoxlayır. Hamısı ✔ olmalıdır. |
| `npm run check` | Kodda yazı/tip səhvi axtarır. |
| `npm run backup` | İndi backup götürür. |
| `npm run restore -- <fayl> <yeni.db>` | Backup-ı açır və yoxlayır. |
| `npm run demo` | **Demo baza** yaradır: `data/demo.db` — 1 avqustdan bu günə hər gün kassa qaydaları ilə "yaşanır" (smenalar, ~90 çek/gün, endirim, ikram, staff, tədarük, xərclər, ay sonu sayım). Əsl bazaya (`data/passengers.db`) toxunmur. Hər dəfə təzədən yaradır. |
| `npm run dev:demo` | Proqramı demo baza ilə açır (http://localhost:8000). Demo PIN-lər: Admin `1111`, Aysel `2222`, Murad `3333`, Leyla `4444`. |

## Baza

Bütün cədvəllər, sütunlar və bazanı əllə necə təhlükəsiz dəyişmək: **[DATABASE.md](DATABASE.md)**.

## Qovluqlar — hansı fayl nə edir

```
src/
├── server.ts            Proqramın başlanğıcı. Hər şeyi birləşdirir.
│
├── database/            BAZA
│   ├── db.ts            Bazaya qoşulma, sorğu köməkçiləri
│   └── migrations/      Cədvəllərin quruluşu (SQL)
│
├── lang/                DİL — ekran mətnlərinin Azərbaycancası (`az.ts`: ingiliscə → azərbaycanca) və onu tətbiq edən `index.ts`
├── logic/               İŞ QAYDALARI — "beyin", ekrandan asılı deyil
│   ├── types.ts         Masa, sifariş, məhsul nədən ibarətdir
│   ├── orders.ts        KASSA: məhsul əlavə et, ödə, staff, ləğv et
│   ├── catalog.ts       ERP: məhsullar və kateqoriyalar
│   ├── ingredients.ts   ERP: xammal (dən, süd, stəkan) və reseptlər
│   ├── units.ts         Xammal vahidləri: g, ml, pcs (2400 g → "2.4 kg")
│   ├── costs.ts         Maya dəyəri: bir porsiya neçəyə başa gəlir, orta alış qiyməti
│   ├── stock.ts         ERP: ədədlə sayılan məhsullar (desertlər) — mal gəldi, xarab oldu, sayım
│   ├── tables-admin.ts  ERP: masa yerləri (Floor, Terrace…), masa əlavə et / növünü dəyiş / gizlət
│   ├── usage.ts         Xammal sərfi (resept üzrə və real), istənilən günün stoku və dəyəri
│   ├── cashbank.ts      Kassa və bank qalığı, sayım (səhv tərəfə yazılmış xərc ipucu), köçürmə, sahibkar pulu
│   ├── audit.ts         Dəyişiklik jurnalı: kim, nə vaxt, nəyi dəyişib (əvvəl → sonra)
│   ├── backup-status.ts Son backup-ın nəticəsi (backups/last.json): oldu? USB? mail?
│   ├── disk-health.ts   Diskin sağlamlığı (backups/disk.json): köhnəlib? xarab yerləri var?
│   ├── kiosk.ts         "Close POS screen": kassa ekranını bağlayır (data/kiosk-closed, deploy/kiosk.sh)
│   ├── reports.ts       Hesabatlar: günlük satış, dashboard, staff, aylıq xalis mənfəət, anbar dəyəri
│   ├── auth.ts          Giriş: PIN, sessiya, rollar (admin / cashier)
│   ├── shifts.ts        Smena: açmaq, bağlamaq, təhvil (hand over), kassa sayımı, Z-hesabat
│   ├── expenses.ts      Xərclər: kassadan "Cash out", ERP xərcləri, ayın gəliri / xərci
│   ├── payroll.ts       Aylıq ödənişlər (maaş + kirayə, kommunal…): bu ay ödənilən / qalan, "Pay"
│   ├── suppliers.ts     Tədarikçilər: nə gətirirlər, mal qəbulu (stok + borc), ödəniş (xərc olur)
│   ├── settings.ts      ERP → Settings: çap açıq/bağlı, printer, qəbz mətni
│   ├── tickets.ts       Çeklərin mətni: bar çeki, qəbz (Azərbaycanca: "Kruasan   2   4.00   8.00" — məhsul, say, qiymət, cəm), X/Z hesabat
│   ├── printing.ts      Çap növbəsi + ESC/POS (USB / şəbəkə printer)
│   ├── money.ts         Pul formatı (18.40 ₼), tarix, sifariş nömrəsi
│   └── errors.ts        İstifadəçiyə göstərilən səhv (qırmızı bildiriş)
│
├── screens/             EKRANLAR — istifadəçinin gördüyü HTML
│   ├── layout.ts        Hər səhifənin ortaq çərçivəsi və yuxarı zolaq
│   ├── html.ts          HTML yazmaq üçün köməkçi
│   ├── login.ts         Giriş: kim işləyir? → PIN, ilk quraşdırma
│   ├── shift.ts         Smena aç / bağla / Z-hesabat
│   ├── tables.ts        KASSA: masalar ekranı
│   ├── order.ts         KASSA: masanın sifariş ekranı (məhsullar + sifariş paneli)
│   ├── payment.ts       KASSA: ödəniş pəncərəsi (endirim, Cash / Card / Cash + Card, numpad)
│   ├── cash-out.ts      KASSA: "Cash out" pəncərəsi (kassadan pul götürüb xərc)
│   └── admin/           ERP PANELİ
│       ├── layout.ts    Sol menyu və səhifə çərçivəsi
│       ├── dashboard.ts Bugünkü satış (nağd / kart ayrı), bu ay gələn / gedən pul, 7 gün, mənfəət/zərər, az qalan stok
│       ├── expenses.ts  Xərclər: ödəniləcəklər, "New expense", öz növlər, ayın siyahısı, aylıq ödənişlər
│       ├── suppliers.ts Tədarikçilər: təkrar sifariş, ödəniş, borc
│       ├── month.ts     Ay adı və ‹ ay › keçidi
│       ├── month-report.ts Aylıq hesabat: xalis mənfəət, itkilər, mənfəət/zərər, pul, gün-gün
│       ├── period.ts    Dövr hesabatı: bir neçə ay birlikdə (3 / 6 / 12 ay, bu il və ya istənilən aylar)
│       ├── sales.ts     Günün çekləri (yalnız satış, maya dəyəri, gross profit)
│       ├── order.ts     Bir çek: Fix payment / Refund (bağlı smenada da: nağd / bank / pul gəlməyib)
│       ├── usage.ts     Usage & stock history: ayın sərfi, resept üzrə vs real, istənilən günün stoku
│       ├── cash.ts      Cash & bank: qalıqlar, sayım, köçürmə, sahibkar, ayın hərəkəti
│       ├── log.ts       Change log: kim nəyi dəyişib
│       ├── products.ts  Məhsullar, məhsul formu + resept, kateqoriyalar
│       ├── ingredients.ts Xammal, qalıqlar və tarixçə
│       ├── stock.ts     Ədədlə sayılan məhsullar (Counted items)
│       ├── tables.ts    Masalar
│       ├── staff.ts     Aylıq staff istifadəsi
│       ├── people.ts    Users (işçilər, PIN) və Shifts (smenalar, Z çap)
│       └── settings.ts  Printer və qəbz ayarları, son çaplar (preview)
│
└── routes/              ÜNVANLAR — hansı linkə nə cavab verilir
    ├── guards.ts        Hər sorğuda: giriş edilib? admin-dir?
    ├── auth.ts          Giriş, PIN, smena aç/bağla, hesabatlar
    ├── pos.ts           /pos/...  (kassa, Cash out)
    └── admin.ts         /admin/...  (ERP)

public/                  Brauzerə gedən fayllar
├── css/tokens.css       Rənglər, ölçülər, şriftlər (brend)
├── css/components.css   Düymə, kart, siyahı və s. görünüşü
└── js/pos.js          Brauzerdə işləyən hissə: numpad, saat, bildirişlər

scripts/                 Ayrıca işləyən əmrlər: seed, demo (demo baza), backup, restore, disk-check
tests/                   Avtomatik yoxlamalar
deploy/                  Kassa kompüterinə quraşdırma faylları (avtomatik açılış, backup vaxtı, disk yoxlaması, SQL ekranı)
data/                    BAZA FAYLI (passengers.db) — silməyin!
backups/                 Backup-lar
```

## Bir düymə basılanda nə olur?

Məsələn kassir **Table 3**-də **Latte**-yə toxunur:

1. Brauzer `POST /pos/tables/3/items` göndərir — `routes/pos.ts`
2. Qayda işləyir: masada açıq sifariş yoxdursa yaradılır, Latte əlavə olunur, cəm hesablanır — `logic/orders.ts → addItem()`
3. Yeni sifariş paneli hazırlanır — `screens/order.ts → orderPanel()`
4. Brauzer yalnız sağdakı paneli dəyişir (səhifə yenidən yüklənmir) — htmx

Yəni: **routes** (ünvan) → **logic** (qayda) → **screens** (görünüş).

## Gündəlik iş

1. **İlk dəfə**: proqram admin üçün ad və PIN soruşur (`/setup`). Sonra ERP → Users-dən kassirləri əlavə edin.
2. **Səhər**: kassir adına toxunur, PIN yazır → **Open shift**: kassada olan pulu yazır.
3. **Gün ərzində**: satış. Kassir dəyişəndə yuxarıda **adına toxunur → yeni kassiri seçir → PIN**: səhifədən çıxmadan keçir, smena eyni qalır. 10 dəqiqə toxunulmasa ekran özü kilidlənir.
   **Admin** giriş ekranında **"ERP login ›"** ilə smena açmadan birbaşa ERP-yə girir.
4. **Smena dəyişəndə / axşam** → **Close shift**: istəsəniz **Print X report**, kassadakı pulu sayıb yazırsınız, fərq görünür. Sonra:
   - **Hand over ›** — növbəti kassir adını seçib PIN yazır; sayılan pul onun smenasının başlanğıcı olur, açıq masalar ona keçir;
   - **Close shift** — smena bağlanır, Z-hesabat görünür (**Print Z report** ilə çap; avtomatik çap olunmur). Açıq masalar növbəti smena açılanda ona keçir.
   Açıq masalar heç vaxt itmir.
5. **Kassadan pul götürəndə** → yuxarıda **Cash out**: məbləğ və nə üçün. **Salary** — kimə maaş verildiyini seçirsiniz (adminlər siyahıda görünmür; hər kəs üçün ERP → Users → Edit → **Gets a salary** ilə dəyişir); **Supplier** — hansı tədarükçüyə ödənildiyini seçirsiniz (borcu azalır, mənfəətdən ayrıca çıxılmır); **Market / Repairs / Extra / Other** — qalan xərclər, qısa qeydlə (məs. "Salfet"). Süd, sirop kimi stokda sayılan mal üçün **Market yox, Supplier** seçin, yoxsa mənfəətdən iki dəfə çıxılar. Malın özü ERP → Suppliers-də qəbul olunur; pulu Cash out ilə verilibsə, orada **Not paid** seçilir. Bu pul smenanın gözlənilən nağdından çıxılır, Z-hesabatda "Cash out" sətri olur və ERP → Expenses-də görünür. Səhv yazılıbsa, smena açıq olduqca həmin pəncərədə **Remove**.

## Xərclər və tədarikçilər

- **ERP → Expenses**: ayın bütün xərcləri, ödənildiyi günə görə. Yuxarıda: bu ay xərclənən, **Still to pay** (ödənməmiş maaş və hesablar, qırmızı), ödənilən aylıq ödənişlər, tədarikçiyə borc. Altında **To pay this month**: bu ay hələ ödənməmiş maaş və hesablar mənfi (qırmızı) görünür, yanında **Pay** düyməsi.
- **New expense**: nə üçün — **Market**, **Repairs**, **Extra**, **Other** + öz növləriniz (kassada Cash out-da da eyni seçimlər), məbləğ, qeyd, **Cash** / **Bank**, tarix. Kirayə, kommunal kimi hər ay olanlar aşağıdakı **Monthly payments** siyahısından ödənilir. (Kassanın siyirməsindən pul yalnız kassada **Cash out** ilə götürülür.)
- **Monthly payments** (səhifənin yuxarısında, bir cədvəl): hər ay təkrarlanan ödənişlər — **Bill** (kirayə, kommunal, internet…) və ya **Salary** (işçi). Hər sətirdə: məbləğ, ödənilən, qalan (qırmızı), **Pay** (məbləğ, **tarix**, Cash / Bank) və **Edit**. **Qabaqcadan ödəmək**: › ilə gələn ayı açıb Pay basın — tarix gələn ayın 1-i olur və ödəniş o aya düşür (məs. dekabr kirayəsini 28 noyabrda vermək). **Remove**: bu ay hələ ödənməlidir ("Last month" nişanı), gələn aydan siyahıda olmur; Edit → Save ilə geri qaytarmaq olar. Səhvən əlavə olunub heç ödənməyibsə dərhal silinir. Bu yalnız plandır: Pay basılana qədər pul çıxmış sayılmır. Ödəniş **seçdiyiniz tarixin ayına** düşür: keçən ayın maaşını gec versəniz, tarixi 31.10 seçin — oktyabra düşəcək. Ayın əvvəlində keçən aydan ödənməyənlər yuxarıda sarı qutuda çıxır (tarix özü keçən ayın son günü olur). **Edit** ilə ad / məbləğ dəyişir (məs. maaş artımı): yeni məbləğ bu aydan keçərlidir, keçən aylar köhnə məbləğlə qalır. Bill həmin ay bir dəfə ödənəndə bağlanır (məbləğ fərqli olsa da); maaş hissə-hissə ödənə bilər.
- **Dil**: ERP → **Settings** → **Language · Dil** → *Azərbaycanca* → **Save language**. Kassa, ERP, bar çeki və X/Z/gün hesabatları bütün kompüterlərdə dəyişir; eyni yerdən ingiliscəyə qayıtmaq olar. Qonaq çeki həmişə Azərbaycancadır. Bir sözün tərcüməsi xoşunuza gəlmirsə, `src/lang/az.ts` faylında sağ tərəfi dəyişin.
- **Öz xərc növləri**: "New expense" formasının altında **+ Add type** (məs. Cleaning). Yeni növ həm ERP-də, həm POS "Cash out"-da seçilir; × ilə gizlədilir, köhnə xərclər öz növünü saxlayır.
- **ERP → Suppliers**: hər tədarikçinin **gətirdiyi mallar** siyahısı var (Milk farm → Milk; Fine Cup → sirop, Coca-Cola). Yeni malı birbaşa tədarikçinin səhifəsində **New item** ilə yaradın (ad, vahid) — dərhal onun siyahısına düşür; ədədlə satılan mal (su, desert) üçün oradakı "counted item" linki. Yeni xammalı Ingredients səhifəsində "Supplier" seçərək də yaratmaq olar; xammalın səhifəsində "Who brings it".
- **Tədarikçi nə gətirir**: tədarikçi əlavə edəndə "What do they bring?" altında xammal və sayılan məhsulları işarələyirsiniz. Sonra dəyişmək üçün tədarikçinin səhifəsində **Edit items ›**. Sifariş formunda yalnız bunlar çıxır.
- **New order** (təkrar sifariş): tədarikçinin malları keçən dəfəki miqdar və qiymətlə özü dolur — gələnləri işarələyin (yazanda özü işarələnir), fərqlisini dəyişin, **Not paid** / **Cash** / **Bank** seçib **Receive order**. Stok artır, orta maya dəyəri yenilənir. Not paid → borc artır; Cash / Bank → bütün sifariş dərhal ödənir (xərc). Ödəniş seçimi də keçən dəfəki kimi başlayır. Səhv qəbul silinəndə stok geri götürülür.
- **Pay what we owe**: borcu sonra ödəyəndə (məs. 150 ₼ borcdan 100 ₼) — borc 50 ₼ qalır, ödəniş xərc olur (Suppliers), Cash və ya Bank.
- **Bir düymə, çox növ** (məs. əlavə sirop): adı `Syrup: Vanilla`, `Syrup: Caramel` kimi (iki nöqtə ilə) yazılan məhsullar kassada bir **Syrup** düyməsi olur; basanda hansı növ olduğu seçilir. Hər növ ayrıca məhsuldur: öz qiyməti, resepti və stoku var. Yeni növ üçün ERP → Products → New product, adı `Syrup: ...`, eyni kateqoriya, sonra resepti.
- **Axtarış**: Products, Ingredients, Counted items, Usage və tədarikçi səhifələrində böyüdücü şüşə (axtarış) düyməsi var, basanda sahə açılır (siyahıda 8 və daha çox sətir olanda). Yazdıqca uyğun gəlməyənlər gizlənir; ə, ş, ü kimi hərflər e, s, u ilə də tapılır. Gizlənən sətirdə yazılan miqdar və işarə itmir.
- Xammal və Counted items səhifəsində artıq yalnız **Counted** (sayım) və **Waste** var; mal qəbulu tədarikçi üzərindən gedir. Sayımda fərq pulla göstərilir: **Lost** (az çıxdı) / **Extra** (çox çıxdı).
- **Məhsul kodu** özü dolur: kateqoriyanın hərfləri + növbəti nömrə (Coffee → CF-09, Cold → CL, Cocktails → CK, Desserts → DS-06): hərflər kateqoriyanın ingiliscə adından (ilk hərf + növbəti samit). Kateqoriyanı dəyişəndə kod da dəyişir; istəsəniz özünüz yaza bilərsiniz.
- **İş günü gecə 02:00-da bitir**: 01:30-da vurulan satış hələ dünənki gündür. Saat 02:00-dan sonra açılan hər smena yeni günün smenasıdır (nömrə yenidən Shift 1-dən başlayır).
- **Bağlanmamış smena özü bağlanır**: smena 02:00-dan sonra hələ açıqdırsa, proqram onu özü bağlayır (bağlanma vaxtı 02:00, kassa "Not counted") — o, dünənki hesabatda qalır. Səhər yeni smena açılır, açıq masalar ona keçir.
- **ERP → Shifts gün-gün**: hər iş günü ayrıca başlıqla ("Wednesday, 18 November · 412.50 ₼ · 3 shifts"), altında Shift 1, Shift 2 … — vaxt, kim açıb/bağlayıb, satış, kassa fərqi, Z report.
- **Hansı smena**: ERP → Sales-də hər çekin yanında "Shift 1", "Shift 2" … — həmin iş gününün neçənci smenası (basanda smena səhifəsi açılır, kim açıb orada görünür).
- **Sales (Day / Month)**: ERP → Sales yuxarıda "Day" və "Month" seçimi. Burada **yalnız satış** görünür: Day = günün hər çeki: endirimdən əvvəl, endirim, ödənilən, satılan malın maya dəyəri, **gross profit** + cəm sətri. Month = ayın hər günü bir sətir: çek sayı, endirimdən əvvəl, endirim, ödənilən, nağd, kart, maya dəyəri, gross profit, marja. Staff, ikram, waste və xərclər yalnız **Monthly report**-dadır. Günə basanda o günün çekləri açılır.
- **Bir çek** (Sales-də çek nömrəsinə basın): mallar, endirim, necə ödənib. **Fix payment** — kassada səhv düymə basılıbsa (Cash əvəzinə Card) düzəldin; cəm dəyişmir, smena bağlıdırsa onun gözlənilən nağdı yenidən hesablanır. **Refund** — qonağa bütün pulu qaytarmaq (səbəb yazılır). Smena açıqdırsa pul siyirmədən çıxır, Z-də "Refunds" sətri çıxır. Smena bağlıdırsa seçirsiniz: **Given back in cash** / **by bank** (pul bu gün kassadan / bankdan çıxır, Cash & bank-da görünür) və ya **Money never came** (pul heç gəlməyib — satışdan silinir, həmin smenanın gözlənilən nağdı yenidən hesablanır). Hər halda satış 0 olur, hazırlanan malın maya dəyəri itki (Treats) sayılır.
- **Kim satıb**: ERP → Sales və ERP → Shifts → smena səhifəsində hər çekin yanında "By" — çeki bağlayan (pulu alan) şəxs. "Switch user" ilə başqası keçəndə onun satışları onun adı ilə görünür; "Murad → Aysel" = Murad açıb, Aysel bağlayıb.
- **Counted items** (ədədlə satılan: desert, Coca-Cola …): siyahıda ad, kim gətirir, qiymət, maya dəyəri, stok. **New counted item**: ad, kateqoriya, qiymət, maya dəyəri, indi neçə var, kim gətirir (tədarikçinin sifariş formunda çıxır). Mala basanda: **Count** (indi neçə var), **Waste** (neçə xarab oldu, niyə), detallar və həmin malın tarixçəsi.
- Endirim satış və mənfəətdən çıxılır. Çekdə "Ara cəm", sonra "ENDİRİM 10%  −2.25", sonra böyük "YEKUN … AZN", Z hesabatında "Discounts" görünür, ERP → Sales-də çekin yanında "−10%" və ya məbləğ.
- **Cash + Card** (hissəli ödəniş): kartla ödənən hissəni numpad-la yazırsınız, qalanı nağddır. Kassada gözlənilən pula yalnız nağd hissə düşür; hesabatlarda nağd və kart ayrıca sayılır.
- **Discount · Treat** (Pay-ın üstündə): üç bölmə — **Percent %**: hazır −10% / −20% / −25% / −50% və ya numpad-la öz faiziniz; **Amount ₼**: numpad-la məbləğ; **Treat** (ikram): hər malın yanında − n + ilə neçəsinin pulsuz olduğunu seçirsiniz. Faiz sifarişə mal əlavə olunanda özü yenidən hesablanır, məbləğ sabit qalır (mal çıxarılıb cəm azalsa endirim müvəqqəti kiçilir, mal geri əlavə olunanda yazdığınız məbləğə qayıdır), "No discount" silir.
- **Cancel order** bara göndərilmiş mal varsa soruşur: **hazırlanıb** (waste kimi stokdan və xammaldan silinir, Monthly report-da itki) və ya **hazırlanmayıb** (stok dəyişmir). Ödəniş pəncərəsində cəm artıq endirimli və ikramsızdır.
- **İkram (Treat)**: satış deyil (pul yoxdur), amma stokdan düşür; maya dəyəri itki kimi "Treats" adı ilə göstərilir — gündəlik cədvəldə ayrıca sütun, aylıq hesabatda itkilər sırasında, smena/Z hesabatında. Çekdə malın altında "ikram (pulsuz) 1  −4.00" (mənfi sətir).
- **Stok azalanda**: satışdan sonra həmin satışın işlətdiyi xammal / sayılan məhsul az qalıbsa, kassada aşağıda qırmızı "Running low — order more" pəncərəsi çıxır (kim gətirir də yazılır), OK ilə bağlanır. **Close shift**-də bütün az qalanların siyahısı çıxır və "I saw the list" işarələnmədən smena bağlanmır.
- **Böyük monitor**: ERP → Settings → **Text size** → "Larger text" — həmin kompüterdə ERP 30% böyük görünür (notebook-da normal qalır). Geri: "Normal text".
- **Hesab çeki (Print bill)**: kassada sifariş ekranında **Discount · Treat**-in yanında **Print bill** — qonağa ödənişdən əvvəl hesab çeki: mallar, qiymət, endirim, ikram ("ikram (pulsuz)") və cəm; üstündə "HESAB", nağd/kart yoxdur. Sifariş açıq qalır, hesabata heç nə yazılmır; endirim etsəniz də, etməsəniz də istədiyiniz qədər çap edə bilərsiniz. Çek printerindən çıxır (ERP-də "Receipts" bağlı olsa belə).
- **Məbləğlər gizli açılır**: ERP açılanda bütün pul rəqəmləri `•••••` kimi görünür (yanınızda kimsə olsa görməsin); yazılar, saylar və tarixlər oxunur ("Rent · •••••"). Menyunun yuxarısında, PASSENGERS yazısının yanında **göz işarəsi** — basanda görünür, bir də basanda (üstündən xətt çəkilmiş göz) yenə gizlənir. Göstərilən qalır, ta ki ERP kilidlənənə (Lock) və ya brauzer bağlanana qədər; yenidən girəndə yenə gizli açılır.
- **Menyunu sadələşdirmək**: ERP → Settings → **Menu** — görmək istəmədiyiniz bölmələrin işarəsini götürüb **Save menu**. Onlar soldakı menyudan yox olur, heç nə silinmir; yenidən işarələsəniz qayıdır. Dashboard və Settings həmişə qalır.
- **ERP → Period report**: bir neçə ay birlikdə — **Last 3 / 6 / 12 months**, **This year** və ya istənilən ilk və son ay. Yuxarıda cəm: satış (dövriyyə), nağd / kart, ümumi mənfəət, xalis mənfəət; altında ay-ay cədvəl (aya basanda Monthly report açılır), itkilər və xərclər növə görə. Hər ay Monthly report-dakı kimi hesablanır.
- **ERP → Monthly report**: istənilən ay (‹ ›). Mənfəət pillə-pillə: satış − maya dəyəri − itkilər = **Profit from goods** (malın və satışın nəticəsi) − sabit xərclər (kirayə, maaş, kommunal…) = **Net profit** (kafenin həqiqətən qazandığı; ödənməmiş aylıq ödənişlər varsa, onlardan sonra təxmini rəqəm də yazılır). İtkilər bir sırada: staff istifadəsi (maya dəyəri ilə), waste, sayım fərqi (itən − artıq çıxan). Ən yuxarıda pul (nağd baxış): gələn, ayrıca nağd və kart, gedən, qalan, tədarikçi borcu, anbardakı malın dəyəri. Mənfəət/zərər addım-addım: menyu qiyməti ilə satış − endirim = satış (endirim artıq satışdan çıxıb, ikinci dəfə çıxılmır); satış − maya dəyəri = ümumi mənfəət; − staff − waste − sayım = maldan mənfəət; − bu ay ödənilən xərclər (maaş, market, təmir, extra, other… tədarikçi ödənişi YOX) ± smenalar sayılanda çıxan əskik/artıq pul (**Drawer differences**; sayılmamış smena daxil deyil) = xalis mənfəət. Əskik pul artıq mənfəətdən çıxılıb — sonradan onu Expenses-ə ayrıca yazmayın. Səbəbi yazılmamış Cash out-dursa: ERP → Shifts → həmin smena → **+ Forgotten cash out** — əskik özü düzəlir, pul maaş / tədarükçü / xərc kimi öz yerinə düşür (səhvdirsə, orada **Remove**). Səhv yazılmış istənilən Cash out-u da admin eyni yerdə (və ya **Expenses → Delete**) silə bilər, smena bağlı olsa da: smenanın gözlənilən nağdı və ayın mənfəəti özü düzəlir, silinmə **Change log**-da qalır. Altda gün-gün cədvəl (Sales → Month-dakı sütunlar + staff, ikram — məbləğ və ədəd, mənfəət) və ən çox satılanlar. Money bölməsi yalnız puldur (nə girdi, nə çıxdı); mənfəət yalnız istifadə olunan malı və xərcləri çıxır — tədarükçü borcu və alınan mal mənfəətə təsir etmir.
- **Tədarikçidən alınan mal mənfəətə necə düşür**: alınan mal əvvəl anbara girir (pul hələ itməyib, mal şəklində durur). Mənfəətə yalnız satılanda (maya dəyəri), xarab olanda (waste), staff istifadə edəndə və ya sayımda əskik çıxanda düşür. Ona görə tədarikçi ödənişi xalis mənfəətdə yoxdur — yoxsa eyni mal iki dəfə çıxılardı. "Left this month" (qalan pul) isə mənfəət deyil: onun bir hissəsi anbardakı maldır və ya borcdur.
- **ERP → Cash & bank**: kassada (siyirmə + seyf) və bankda **indi nə qədər pul var**. Kassa = nağd satış + smena sayım fərqləri − nağd xərclər; Bank = kart satışı − bank xərcləri. **Count**: real pulu sayıb yazırsınız → fərq göstərilir; eyni məbləğdə səhv tərəfə yazılmış xərc və ya çek varsa ("Expense 45.00 ₼ is booked as cash — was it paid by bank?") linki ilə çıxır. Düzəldib yenidən yoxlayın; qalan fərqi **Write the difference down** yazır. **Move money**: kassa → bank (və ya əksi), **Owner** götürdü / qoydu (xərc deyil, mənfəət dəyişmir). Aşağıda ayın gələn / gedən pulu sətir-sətir və hərəkətlər (Remove ilə silinir).
- **Xərc səhv tərəfə yazılıbsa** (kartla ödəyib Cash seçmisiniz): ERP → Expenses-də xərcin yanında **→ Bank** / **→ Cash** düyməsi. POS Cash out (siyirmədən) dəyişmir.
- **ERP → Usage & stock history**: ayın hər xammalı / sayılan məhsulu üçün: əvvəl, gələn, satılan, staff, **resept üzrə** sərf, waste, sayım fərqi, sonda; **Over recipe** = reseptdən artıq gedən (waste + sayımda əskik) və faizi, itki ₼. Böyük faiz = resept tutulmur və ya mal itir. **Stock on a day**: istənilən günün sonunda anbarda nə var idi və o günün maya dəyəri ilə dəyəri.
- **ERP → Change log**: kim, nə vaxt, nəyi dəyişib — hər ERP formu bir sətir yazır, redaktədə "price: 5.80 ₼ → 6.00 ₼" kimi. Kassada çek ləğvi və Cash out da yazılır. Gün və şəxs üzrə süzgəc.
- **Masa yerləri və növü**: ERP → Tables-də yuxarıda **Areas** — Floor, **+ Add area** ilə Terrace, Upstairs… (adı dəyişir, boş yer × ilə silinir). Masa əlavə edəndə və ya sonra **Type** seçilir: bir yer (Floor, Terrace…) və ya **Takeaway** (məs. Wolt, Bolt Food ayrıca takeaway "masası"). Kassada hər yer öz başlığı altında görünür. Dashboard satışı zal / takeaway / staff üzrə ayırır. Ən azı bir Takeaway qalır; Staff dəyişmir.
- Xərclər **gündəlik mənfəət / zərərə qatılmır** — o, satış − maya dəyəri − waste olaraq qalır. Xərclər yalnız aylıq "gələn / gedən pul"da görünür.

## Printer

ERP → **Settings**: hər biri ayrıca açılıb-bağlanır.
- **Bar tickets** — sifarişdə **Send to bar** yalnız yeni məhsulları çap edir; ödənişdə göndərilməmiş qalan özü gedir; azaldılan/ləğv olunan məhsul üçün **CANCEL** çeki.
- **Guest receipt** — ödənişdən sonra qəbz. Başlıq və alt yazı Settings-də dəyişir.
- **Smena nömrəsi hər gün 1-dən başlayır**: "Sun 27 Dec · Shift 1", "Shift 2"… (iş günü 02:00-da bitir).
- **Pulsuz və ya qiyməti hələ bilinməyən mal**: tədarikçinin New order formasında qiyməti boş qoyun — stok artır, borc yazılmır, maya dəyəri dəyişmir.
- **Limonad (sirop seçimi)**: məhsulun səhifəsində **Guest chooses** → neçə sirop, hərəsi neçə ml, hansılardan. Kassada düyməyə basanda siroplar açılır (eynisi iki dəfə = ikiqat). Sabit hissə (qazlı su, limon) adi reseptdədir; stokdan resept + seçilən siroplar düşür, çekdə və bar kağızında içindəkilər yazılır.
- **Hesabatları kim görür**: işçi kassadakı **Reports**-da yalnız bu günü görür və çap edir; köhnə günləri yalnız admin açır (ünvanı əl ilə yazsa da açılmır).
- **Smenalar arası pul (Cash between shifts)**: ERP → **Shifts** → **Cash between shifts**. Əvvəlki smena neçə ilə bitib, növbəti neçə ilə başlayıb, arada nə qədər götürülüb və ya qoyulub, smenanın içində nə qədər əskik/artıq çıxıb. Smenalar **arasındakı** fərq yalnız məlumatdır (pul seyfə qoyula bilər), mənfəəti dəyişmir. Smenanın **içindəki** əskik/artıq isə ayın xalis mənfəətinə düşür.
- **Bütün günün hesabatı (Day report)**: günün bütün smenaları bir yerdə, nağd/kart, satılan hər şeyin siyahısı. Kassada **Reports** → Whole day → günü seç → **Print day report**; ERP → **Shifts**-də hər günün yanında **Print day report**. Smena açıq olanda da çıxır (o ana qədər). Z hesabatı isə yalnız bir smenadır. **Cash in the drawer** bölməsi kassadakı nağd pulu smena-smena göstərir: hər smena nə ilə başlayıb, nə olmalı idi, nə sayılıb; **Before shift 2 −43.50 ₼** o deməkdir ki, əvvəlki smena bitəndən sonra növbəti açılana qədər kassadan 43.50 ₼ götürülüb. Gün sonunda pulun hara getdiyini buradan axtar.
- **X / Z reports** — X: açıq smenanın ara hesabatı, Z: bağlanmış smena. Z **istənilən vaxt sonra** da çap olunur: kassada **Reports** (yuxarı zolaq və Open shift ekranı) və ERP → **Shifts** → smenanı aç → **Print Z report**.

**Logo**: qəbz və hesab çekinin üstündə Passengers logosu çap olunur (`public/img/receipt-logo.pbm` — 288 nöqtə enində qara-ağ şəkil, 80 mm-də enin yarısı; ERP-də önizləmə `receipt-logo.png`, fonu şəffaf). Settings → "Logo on receipts" ilə bağlanır; bağlı olanda "Receipt text"-in ilk sətri böyük yazılır. Logoda ad artıq var, ona görə yuxarı mətndə yalnız ünvan qalır. Yeni logo: `magick logo.png -trim -colorspace gray -resize 288x -threshold 60% public/img/receipt-logo.pbm`, sonra `magick public/img/receipt-logo.pbm -transparent white public/img/receipt-logo.png`.

**Azərbaycan hərfləri**: çekdə ə, ş, ç, ğ, ı, ö, ü olduğu kimi çap olunur — hər çekin əvvəlində printerə bizim öz şriftimiz göndərilir (`public/img/receipt-font.bin`; ucuz Xprinter-lərdə türk hərfləri yoxdur). Şrifti dəyişmək: `python3 scripts/make-receipt-font.py`. Printer hərfləri səhv çap edərsə: Settings → "Plain letters" (ə → e, ş → s …).

Qoşulma: **Preview** (printer yoxdursa — çeklər Settings-də ekranda görünür), **USB** (`/dev/usb/lp0`), **Network** (`192.168.1.50:9100`). 80 mm və 58 mm kağız. Çap alınmasa satış dayanmır — çek növbədə qalır, kassada qırmızı "Printer … Retry" düyməsi çıxır.
USB printer üçün kassa kompüterində istifadəçini `lp` qrupuna əlavə edin: `sudo usermod -aG lp kassa`.
Qəbz **fiskal deyil** — Azərbaycanda fiskal çek üçün NKA (onlayn kassa aparatı) tələb olunur.

## Vacib qaydalar

- **Pul qəpiklə saxlanılır**: 4.50 ₼ bazada `450` kimi yazılır. Səhv yuvarlaqlaşdırma olmur.
- **Hər masada bir açıq sifariş.** Sifariş masada qalır, ödənəndə bağlanır.
- **Staff masası** ödənilmir, heç vaxt satış (gəlir) sayılmır, stokdan düşür. Amma maya dəyəri mənfəəti azaldır: gündəlik mənfəətdən və ayın xalis mənfəətindən çıxılır. Kim nə istifadə edib: ERP → Staff use — gün-gün (nə, kim, maya dəyəri; günə basanda o günün çekləri) və məhsul üzrə.
- **Stok yalnız hərəkətlə dəyişir**: satış, staff, mal gəldi, xarab oldu, sayım — hər biri tarixçədə yazılır.
- **İki növ stok var**:
  - *Counted items* — ədədlə satılan məhsullar (desertlər). Stokda yoxdursa satılmır.
  - *Ingredients* — xammal (q, ml, ədəd). İçki satılanda resepti qədər azalır, məs. Latte = 18 q dən + 220 ml süd + 1 stəkan. Xammal qurtarsa belə satış dayanmır — qalıq mənfiyə düşür, ERP qırmızı göstərir, sayım edib "Counted" ilə düzəldirsiniz.
- **Dashboard → Busy hours**: saatlara görə satış (bu gün / 7 gün / 30 gün), ən sıx saat.
- **Gündəlik mənfəət (Dashboard, aylıq hesabatda gün-gün)**: satış − maya dəyəri − staff istifadəsi = mənfəət. Mənfi olsa "Loss" qırmızı göstərilir. Waste və sayım gündəlikdə yoxdur, yalnız aylıq hesabatdadır. Satış növə görə ayrılır: Floor, Takeaway; Staff ayrıca.
- **Maya dəyəri və mənfəət**: tədarikçidən sifariş qəbul edəndə qiyməti yazırsınız (məs. 5 kg dən = 160 ₼) — orta alış qiyməti özü hesablanır. Hər içkinin maya dəyəri reseptdən çıxır (Latte ≈ 1.28 ₼, marja 78%). Satış anında maya dəyəri çekə yazılır, sonra qiymət dəyişsə də keçmiş mənfəət dəyişmir. Ümumi mənfəət = yalnız ödənilmiş çeklər − onların maya dəyəri; Staff-ın maya dəyəri bundan sonra itki kimi çıxılır.
- **Remove** (məhsul, sayılan mal, xammal, kateqoriya, tədarikçi, istifadəçi, masa — redaktə səhifəsində): heç istifadə olunmayıbsa tamamilə silinir; tarixçəsi varsa (satılıb, stok hərəkəti, ödəniş…) yalnız gizlədilir — köhnə çeklərdə və hesabatlarda adı qalır, switch ilə geri açmaq olar. Qadağalar: reseptdə olan xammal, menyuda məhsulu olan kateqoriya, açıq sifarişli masa, Takeaway/Staff, özünüz və son admin.
- **Hər yazma tranzaksiyadadır**: elektrik kəsilsə belə yarımçıq çek qalmır.
- **Ekranlar ingiliscədir.**
- **PIN heç vaxt açıq saxlanmır** (yalnız şifrələnmiş "hash"). 5 yanlış PIN → 1 dəqiqə kilid. ERP-ni yalnız admin açır.
- **Smena olmadan satış olmur**; açıq masalar növbəti smenaya keçir. Hər çekdə smena və kimin bağladığı yazılır.

## Kassa kompüterinə quraşdırma

Sistem: **Xubuntu 26.04 LTS** (64-bit). Quraşdırma vaxtı internet lazımdır.

**1. Kompüterin başında (bir dəfə):**

- BIOS-da "Restore on AC power loss" → **Power On**: işıq gedib-gələndə kompüter özü açılır (heç kim düyməni basmasa da), proqram, backup və kassa ekranı da özü başlayır.
- Xubuntu-nu qurun: "Erase disk", saat qurşağı **Baku**, istifadəçi — öz adınız (idarəçi), kompüterin adı `passengers-kassa`. `kassa` istifadəçisini skript özü yaradır.
- Terminalda:

```bash
sudo apt update && sudo apt upgrade -y && sudo apt install -y openssh-server rsync
```

```bash
hostname -I
```

**2. Öz kompüterinizdən** (IP — yuxarıdakı əmrin göstərdiyi ünvan):

```bash
bash deploy/update.sh ibrahim@192.168.1.25
```

Bu əmr kodu yoxlayır (`npm run check`, `npm test`), SSH ilə kassa kompüterinə göndərir və orada `sudo bash deploy/install.sh` işlədir. **Yeniləmə də eyni əmrdir** — baza, backup-lar və `.env` heç vaxt dəyişmir; POS bir anlıq yenidən başlayır, ona görə kafe bağlı ikən yeniləyin. Tailscale qurulandan sonra IP əvəzinə `ibrahim@passengers-kassa` yazmaq olar (hər yerdən).

`install.sh`: Node.js 24, Chromium və köməkçi proqramları qurur (`rsync`, `smartmontools`, `sqlite3`, `pipx`, `curl`), proqramı `/opt/passengers-pos`-a köçürür, `kassa` istifadəçisini yaradır (printer üçün `lp` qrupunda), paketləri qurur, `.env` faylını yaradır və bunları işə salır (`deploy/` qovluğu):

- `passengers.service` — kompüter açılanda proqram avtomatik başlayır
- `passengers-backup-quick.timer` — hər 2 saatdan bir (01:00, 03:00 … 23:00) sürətli backup: `backups/` və USB, mail yoxdur. Fayl adının sonunda `-q` olur; kompüterdə 2 gün, USB-də 7 gün saxlanır. İçindəki məlumat tam backup ilə eynidir (bütün baza). Fayl adı: `passengers-2026-11-24_1500-q.db.gz.enc` (tarix, saat; `-q` = sürətli). Bir backup ~2 MB-dır (4 ay satış), il ərzində ~6 MB-a qədər böyüyür; USB-də son 7 günün hamısı qalır: ~100 fayl (indi ≈ 170 MB, bir ildən sonra ≈ 600 MB), 8 GB fləşka bəs edir. Disk xarab olsa, ən çoxu son 2 saatın satışı itir.
- `passengers-backup.timer` — gündə 2 dəfə tam backup: 14:00 və 02:30 (iş günü bitəndən sonra). Kompüter o vaxt sönülüdürsə, açılan kimi çıxarılır. Hər tam backup: `backups/`, USB və mail. Kompüterdə 30 gün + hər aydan biri (12 ay), USB-də son 7 gün (`BACKUP_USB_KEEP_DAYS`) saxlanır.
- `passengers-disk.timer` — gündə bir dəfə (11:00 və kompüter açılandan 10 dəqiqə sonra) diskin sağlamlığını yoxlayır (`smartctl`): xarab yerlər, oxunmayan yerlər, köhnəlmə.
- `passengers-sql.service` — SQL ekranı (sqlite-web), aşağıya baxın
- `passengers-kiosk.desktop` + `kiosk.sh` — kompüter açılanda `kassa` parolsuz özü girir, kassa ekranı Chromium-da tam ekranda açılır; brauzer bağlansa 2 saniyəyə yenidən açılır. Masaüstünə keçmək üçün: ERP → Settings → **Close POS screen** (yalnız admin); masaüstündəki **Passengers POS** ikonu (ilk dəfə "Mark executable" soruşa bilər) və ya kompüteri yenidən başlatmaq kassanı geri açır. Ekran qaralmır, kilidlənmir, kompüter yuxu rejiminə keçmir. Snap yeniləmələri yalnız gecə 03:00–05:00.
- **Tailscale** və **RustDesk** — uzaqdan giriş, aşağıya baxın

Sonra `/opt/passengers-pos/.env` faylındakı boş yerləri doldurmaq qalır: backup parolu, USB qovluğu, Gmail ünvanı və "App password", backup-ın gedəcəyi mail, SQL ekranının parolu (`SQLITE_WEB_PASSWORD`).

**Elektrik kəsiləndə**: baza hər satışı dərhal diskə yazır (`PRAGMA synchronous = FULL`), ona görə işıq qəfil getsə də son satış itmir və baza zədələnmir.

**Backup və disk yoxlaması**: ERP → Settings → **Backup** — son backup nə vaxt olub, USB-yə köçübmü, maillə gedibmi (son tam backup-ın vaxtı ilə), disk sağlamdırmı və neçə gündür işləyir. Nəsə qaydasında deyilsə (backup alınmayıb, 26 saatdan köhnədir, fləş taxılmayıb, mail getməyib, diskdə xarab yerlər var), Dashboard-un ən üstündə sarı xəbərdarlıq çıxır. Disk xəbərdarlığı çıxanda: USB-dəki backup-ın təzə olduğunu yoxlayın və diski tezliklə dəyişin.

**Backup parolu nə üçündür?** Hər backup faylı bu parolla kilidlənir (şifrələnir). Backup USB fləşdə və mailbox-da durur; fləş itsə və ya mail oğurlansa, parolu bilməyən faylı aça bilməz — satışlar, işçilər, maaşlar, tədarikçilər görünmür. Parolu itirsəniz backup-lar açılmaz, ona görə kağıza yazıb saxlayın. Boş qoysanız backup kilidsiz olur.

### Uzaqdan giriş: Tailscale və RustDesk

İkisi fərqli işlər görür:

- **RustDesk** — kassa kompüterinin **ekranını** evdən görüb idarə etmək (AnyDesk kimi). Tailscale-siz də işləyir. Quraşdırmadan sonra RustDesk-i menyudan açın, ID-ni yazın, Settings → Security-də daimi parol qoyun və "Start on boot"-u açın.
- **Tailscale** — kassa kompüteri ilə telefonunuz / noutbukunuz arasında **gizli şəxsi şəbəkə**. Ekranı paylaşmadan, birbaşa brauzerdə ERP-ni və SQL ekranını açırsınız; internetə heç nə açılmır. Bir dəfə:

```bash
sudo tailscale up
```

```bash
sudo tailscale serve --bg --http=8000 localhost:8000
```

```bash
sudo tailscale serve --bg --http=8080 localhost:8080
```

Telefonda / noutbukda da Tailscale qurub eyni hesabla girin. Sonra brauzerdə: `http://<kompüterin-adı>:8000/admin` (ERP) və `http://<kompüterin-adı>:8080` (SQL ekranı). Kompüterin adı Tailscale tətbiqində görünür.

### SQL ekranı (sqlite-web)

Bazaya SQL yazmaq üçün brauzer ekranı: solda cədvəllər, **Query** bölməsində SQL yazıb işlədirsiniz. Kassa kompüterində `http://localhost:8080`, evdən Tailscale ilə. Parol `.env`-dəki `SQLITE_WEB_PASSWORD`-dur (dəyişəndən sonra `sudo systemctl restart passengers-sql`).

**Diqqət**: SQL ilə dəyişiklik ERP-nin qaydalarından keçmir və dəyişiklik jurnalına düşmür. Hər dəyişiklikdən əvvəl backup götürün (`npm run backup`) və `BEGIN; … COMMIT;` içində yazın. Nümunə — test çekini (məs. #123) bütün izləri ilə silmək:

```sql
BEGIN;
DELETE FROM stock_moves      WHERE order_id = 123;  -- stock goes back
DELETE FROM ingredient_moves WHERE order_id = 123;  -- ingredients go back
DELETE FROM money_moves      WHERE order_id = 123;  -- refund money moves
DELETE FROM orders           WHERE id = 123;        -- order_items go with it
COMMIT;
```

Çekin smenası artıq bağlıdırsa, həmin smenanın "gözlənilən nağd" rəqəmi köhnə qalır (Z hesabatında fərq görünə bilər). Terminalda `sqlite3` ilə işləyəndə əvvəlcə `PRAGMA foreign_keys = ON;` yazın, yoxsa `order_items` avtomatik silinmir (SQL ekranında bu artıq açıqdır).

### Windows-a quraşdırma (test kafesi)

Əsas kafe Linux-dadır; Windows yolu bir neçə günlük sınaq üçündür (SQL ekranı və disk yoxlaması yoxdur).

1. GitHub-da (girişlə) **Code → Download ZIP**, ZIP-i `C:\passengers-pos`-a açın.
2. **PowerShell**-i administrator kimi açın:
   ```powershell
   cd C:\passengers-pos
   powershell -ExecutionPolicy Bypass -File deploy\windows\install.ps1
   ```
   Node.js, paketlər, Tailscale, RustDesk qurulur; server Windows istifadəçisi girəndə özü açılır (Task Scheduler → "Passengers POS"), backup hər 2 saatdan bir + 14:00 / 02:30; kompüter yatmır.
3. `notepad .env` — backup parolu, USB qovluğu (məs. `E:\passengers`), mail.
4. **Printer**: quraşdırmadan əvvəl USB ilə taxın — skript onu Windows-un "Generic / Text Only" driveri ilə `XP80` adında qurub paylaşır (Xprinter-in öz driveri lazım deyil). ERP → Settings → Receipt printer: **USB**, yol `\\localhost\XP80` (Windows-da bu artıq default-dur).
5. Kompüteri yenidən başladın: kassa tam ekran açılır (Chrome, yoxdursa Edge). **Alt+F4** bağlayır, masaüstündəki "Passengers POS" yenidən açır.

Printer çek çıxarmırsa və Windows onu "offline" göstərirsə, səbəb adətən fizikidir: printer sönüb və ya USB kabeli çıxıb. Kabeli **eyni USB portuna** taxın (XP80 `USB001` portuna bağlıdır; başqa port yeni port yaradır). Printer görünən kimi Windows növbəsində gözləyən çeklər özü çap olunur.

Yeniləmə: yeni ZIP-i eyni qovluğa açıb (`data`, `backups`, `.env` qalır) `install.ps1`-i yenidən işlədin.
