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
| `npm run dev` | Proqramı açır. Kod dəyişəndə özü yenidən başlayır. |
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
│   ├── orders.ts        Məhsul əlavə et, ödə, staff, ləğv et
│   ├── reports.ts       Hesabatlar (staff istifadəsi)
│   └── money.ts         Pul formatı (18.40 ₼), tarix, sifariş nömrəsi
│
├── screens/             EKRANLAR — istifadəçinin gördüyü HTML
│   ├── layout.ts        Hər səhifənin ortaq çərçivəsi və yuxarı zolaq
│   ├── tables.ts        Masalar ekranı
│   ├── order.ts         Masanın sifariş ekranı (məhsullar + sifariş paneli)
│   ├── payment.ts       Ödəniş pəncərəsi (Cash / Card, numpad)
│   ├── staff-report.ts  Aylıq staff hesabatı
│   └── html.ts          HTML yazmaq üçün köməkçi
│
└── routes/              ÜNVANLAR — hansı linkə nə cavab verilir
    ├── kassa.ts         /kassa/...
    └── reports.ts       /reports/...

public/                  Brauzerə gedən fayllar
├── css/tokens.css       Rənglər, ölçülər, şriftlər (brend)
├── css/components.css   Düymə, kart, siyahı və s. görünüşü
└── js/kassa.js          Brauzerdə işləyən hissə: numpad, saat, bildirişlər

scripts/                 Ayrıca işləyən əmrlər: seed, backup, restore
tests/                   Avtomatik yoxlamalar
deploy/                  Kassa kompüterinə quraşdırma faylları (avtomatik açılış, backup vaxtı)
data/                    BAZA FAYLI (passengers.db) — silməyin!
backups/                 Backup-lar
```

## Bir düymə basılanda nə olur?

Məsələn kassir **Table 3**-də **Latte**-yə toxunur:

1. Brauzer `POST /kassa/tables/3/items` göndərir — `routes/kassa.ts`
2. Qayda işləyir: masada açıq sifariş yoxdursa yaradılır, Latte əlavə olunur, cəm hesablanır — `logic/orders.ts → addItem()`
3. Yeni sifariş paneli hazırlanır — `screens/order.ts → orderPanel()`
4. Brauzer yalnız sağdakı paneli dəyişir (səhifə yenidən yüklənmir) — htmx

Yəni: **routes** (ünvan) → **logic** (qayda) → **screens** (görünüş).

## Vacib qaydalar

- **Pul qəpiklə saxlanılır**: 4.50 ₼ bazada `450` kimi yazılır. Səhv yuvarlaqlaşdırma olmur.
- **Hər masada bir açıq sifariş.** Sifariş masada qalır, ödənəndə bağlanır.
- **Staff masası** ödənilmir, satışa və mənfəətə heç vaxt yazılmır — yalnız stokdan düşür. Aylıq hesabat: `/reports/staff`.
- **Hər yazma tranzaksiyadadır**: elektrik kəsilsə belə yarımçıq çek qalmır.
- **Ekranlar ingiliscədir.**

## Kassa kompüterinə quraşdırma

Node 24 və ya daha yenisi lazımdır. Fayllar `deploy/` qovluğundadır:

- `passengers.service` — kompüter açılanda proqram avtomatik başlayır
- `passengers-backup.timer` — gündə 2 dəfə backup (14:00 və 23:30)
- `passengers-kiosk.desktop` — kassa ekranı tam ekranda açılır

Backup üçün `.env.example` faylını `.env` adı ilə kopyalayıb parol və mail ayarlarını yazın.
