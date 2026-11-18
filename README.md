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

## Qovluqlar — hansı fayl nə edir

```
src/
├── server.ts            Proqramın başlanğıcı. Hər şeyi birləşdirir.
│
├── database/            BAZA
│   ├── db.ts            Bazaya qoşulma, sorğu köməkçiləri
│   └── migrations/      Cədvəllərin quruluşu (SQL)
│
├── logic/               İŞ QAYDALARI — "beyin", ekrandan asılı deyil
│   ├── types.ts         Masa, sifariş, məhsul nədən ibarətdir
│   ├── orders.ts        KASSA: məhsul əlavə et, ödə, staff, ləğv et
│   ├── catalog.ts       ERP: məhsullar və kateqoriyalar
│   ├── ingredients.ts   ERP: xammal (dən, süd, stəkan) və reseptlər
│   ├── units.ts         Xammal vahidləri: g, ml, pcs (2400 g → "2.4 kg")
│   ├── costs.ts         Maya dəyəri: bir porsiya neçəyə başa gəlir, orta alış qiyməti
│   ├── stock.ts         ERP: ədədlə sayılan məhsullar (desertlər) — mal gəldi, xarab oldu, sayım
│   ├── tables-admin.ts  ERP: masa əlavə et / adını dəyiş / gizlət
│   ├── reports.ts       Hesabatlar: günlük satış, dashboard, staff istifadəsi
│   ├── auth.ts          Giriş: PIN, sessiya, rollar (admin / cashier)
│   ├── shifts.ts        Smena: açmaq, bağlamaq, kassa sayımı, Z-hesabat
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
│   ├── payment.ts       KASSA: ödəniş pəncərəsi (Cash / Card, numpad)
│   └── admin/           ERP PANELİ
│       ├── layout.ts    Sol menyu və səhifə çərçivəsi
│       ├── dashboard.ts Bugünkü satış, 7 gün, ən çox satılanlar, az qalan stok
│       ├── sales.ts     Günün çekləri
│       ├── products.ts  Məhsullar, məhsul formu + resept, kateqoriyalar
│       ├── ingredients.ts Xammal, qalıqlar və tarixçə
│       ├── stock.ts     Ədədlə sayılan məhsullar (Counted items)
│       ├── tables.ts    Masalar
│       ├── staff.ts     Aylıq staff istifadəsi
│       └── people.ts    Users (işçilər, PIN) və Shifts (smenalar)
│
└── routes/              ÜNVANLAR — hansı linkə nə cavab verilir
    ├── kassa.ts         /pos/...  (kassa)
    └── admin.ts         /admin/...  (ERP)

public/                  Brauzerə gedən fayllar
├── css/tokens.css       Rənglər, ölçülər, şriftlər (brend)
├── css/components.css   Düymə, kart, siyahı və s. görünüşü
└── js/pos.js          Brauzerdə işləyən hissə: numpad, saat, bildirişlər

scripts/                 Ayrıca işləyən əmrlər: seed, backup, restore
tests/                   Avtomatik yoxlamalar
deploy/                  Kassa kompüterinə quraşdırma faylları (avtomatik açılış, backup vaxtı)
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
4. **Axşam**: bütün masalar bağlanır → **Close shift**: kassadakı pulu sayıb yazır, fərqi görür → Z-hesabat.

## Vacib qaydalar

- **Pul qəpiklə saxlanılır**: 4.50 ₼ bazada `450` kimi yazılır. Səhv yuvarlaqlaşdırma olmur.
- **Hər masada bir açıq sifariş.** Sifariş masada qalır, ödənəndə bağlanır.
- **Staff masası** ödənilmir, satışa və mənfəətə heç vaxt yazılmır — yalnız stokdan düşür. Aylıq hesabat: ERP → Staff use.
- **Stok yalnız hərəkətlə dəyişir**: satış, staff, mal gəldi, xarab oldu, sayım — hər biri tarixçədə yazılır.
- **İki növ stok var**:
  - *Counted items* — ədədlə satılan məhsullar (desertlər). Stokda yoxdursa satılmır.
  - *Ingredients* — xammal (q, ml, ədəd). İçki satılanda resepti qədər azalır, məs. Latte = 18 q dən + 220 ml süd + 1 stəkan. Xammal qurtarsa belə satış dayanmır — qalıq mənfiyə düşür, ERP qırmızı göstərir, sayım edib "Counted" ilə düzəldirsiniz.
- **Mənfəət / zərər (Dashboard)**: gün üzrə satış − maya dəyəri − xarab olan mal (waste) = yekun. Mənfi olsa "Loss" qırmızı göstərilir. Satış növə görə ayrılır: Floor, Takeaway; Staff ayrıca (mənfəətə daxil deyil).
- **Maya dəyəri və mənfəət**: mal gələndə "Paid ₼" yazırsınız (məs. 5 kg dən = 160 ₼) — orta alış qiyməti özü hesablanır. Hər içkinin maya dəyəri reseptdən çıxır (Latte ≈ 1.28 ₼, marja 78%). Satış anında maya dəyəri çekə yazılır, sonra qiymət dəyişsə də keçmiş mənfəət dəyişmir. Mənfəət = yalnız ödənilmiş çeklər − onların maya dəyəri; Staff-ın xərci ayrıca göstərilir, mənfəətə daxil deyil.
- **Məhsul silinmir, gizlədilir**: köhnə çeklərdə adı və qiyməti olduğu kimi qalır.
- **Hər yazma tranzaksiyadadır**: elektrik kəsilsə belə yarımçıq çek qalmır.
- **Ekranlar ingiliscədir.**
- **PIN heç vaxt açıq saxlanmır** (yalnız şifrələnmiş "hash"). 5 yanlış PIN → 1 dəqiqə kilid. ERP-ni yalnız admin açır.
- **Smena olmadan satış olmur**; açıq masa varsa smena bağlanmır. Hər çekdə smena və kimin bağladığı yazılır.

## Kassa kompüterinə quraşdırma

Node 24 və ya daha yenisi lazımdır. Fayllar `deploy/` qovluğundadır:

- `passengers.service` — kompüter açılanda proqram avtomatik başlayır
- `passengers-backup.timer` — gündə 2 dəfə backup (14:00 və 23:30)
- `passengers-kiosk.desktop` — kassa ekranı tam ekranda açılır

Backup üçün `.env.example` faylını `.env` adı ilə kopyalayıb parol və mail ayarlarını yazın.
