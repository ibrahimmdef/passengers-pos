---
name: passengers-ui
description: Passengers Coffee (Coffeeshop & Cosmic Station, Bakı) kassa və ERP proqramının UI qaydaları — brend rəngləri, Apple (iOS/macOS HIG) üslubunda komponentlər, kassa ekranı düzəni, Azərbaycan dilində mətn. Passengers kassa/POS, ERP, admin panel, dashboard, çek və ya hər hansı ekran, HTML/CSS/htmx şablonu yazılanda, UI dəyişdiriləndə və ya dizayn yoxlananda istifadə et.
---

# Passengers Coffee — UI qaydaları

Bu proqram Bakıdakı **Passengers — Coffeeshop & Cosmic Station** kafesinin kassa + ERP sistemidir. Köhnə PC-də (i5 2-ci nəsil, 4–8 GB RAM, HDD, Linux, Chromium app/kiosk rejimi), **internetsiz** işləyir. Hər ekran Apple-ın UI dilində (iOS/macOS HIG) qurulur, rənglər isə brendin kosmik göy-bənövşəyisidir.

## Həmişə

1. Rəngləri, radiusları, şriftləri yalnız `tokens.css`-dəki dəyişənlərdən götür (bu skill-in yanındakı fayl). Layihədə bu fayl `public/css/tokens.css`-dir; ikisini eyni saxla. Kodda xam hex yazma.
2. Hər iki tema işləməlidir: `prefers-color-scheme` + `[data-theme]`. Kassa default olaraq **qaranlıq** temada açılır (brend qaranlıqdır), admin sistem temasına tabedir.
3. Komponent qaydaları üçün `components.md`-ni oxu, yeni komponent yazmazdan əvvəl orada varmı yoxla.
4. Heç bir xarici CDN, Google Fonts və ya şəkil linki yoxdur. PC oflayndır: şrift və ikonlar layihənin `public/` qovluğunda və ya `node_modules`-dan `/vendor/` ilə saxlanılır.
5. Stack: Node 24 + TypeScript + Fastify + `node:sqlite`. Hər ekran `src/screens/` içində ayrı `.ts` faylıdır, HTML `src/screens/html.ts`-dəki `html` tagged template ilə yazılır (avtomatik escape). Ekran faylına SQL və ya iş qaydası yazma — data `src/logic/`-dən gəlir. htmx 2 + az vanilla JS. Ağır JS framework yox. Animasiya yalnız `transform`/`opacity` ilə, `prefers-reduced-motion`-a hörmət et.

## Brend

- **Loqo**: ağ "PASSENGERS" yazısı və üstündə S/sonsuzluq formalı işarə, tünd kosmik dairə fonunda. Loqonu **heç vaxt yenidən çəkmə və ya SVG ilə təqlid etmə**. Fayl `public/img/logo.svg` (və ya `.png`) olaraq sahibindən götürülür. Fayl yoxdursa, yerinə "PASSENGERS" sözünü `--font-display`, 700, `letter-spacing: .04em`, böyük hərflə yaz və istifadəçiyə loqo faylının lazım olduğunu de.
- **Rəng xarakteri**: gecə səması. Əsas fon `--cosmos-950` (#08022A), qatlar ondan yuxarı açılır. Vurğu bir dənədir: `--accent` (ulduz mavisi). Başqa parlaq rəng yalnız status üçündür.
- **Mövzu**: "Cosmic Station" — sərnişin, stansiya, uçuş. Bunu dekorasiya ilə yox, kiçik detallarla ver: sifariş nömrəsi "Uçuş #047" deyil, sadəcə **#047** böyük rəqəmlə; hazır sifariş ekranı vağzal lövhəsi kimi. Ulduz fonu, planet şəkli, emoji, qradiyent — **yox**.

## Apple üslubu (HIG) — necə tətbiq olunur

- **Şrift**: `--font-sans` (SF Pro → Inter fallback). Linux-da SF yoxdur, ona görə Inter lokal paketdən (`@fontsource-variable/inter`, `/vendor/inter/wght.css`) yüklənir. Rəqəmlər `font-variant-numeric: tabular-nums`.
- **Tip şkalası** (iOS adları ilə): Large Title 34/41 bold, Title 1 28/34, Title 2 22/28, Title 3 20/25 semibold, Headline 17/22 semibold, Body 17/22, Callout 16/21, Subhead 15/20, Footnote 13/18, Caption 12/16. Siniflər `tokens.css`-də: `.t-large-title`, `.t-title1` ... `.t-caption`.
- **Səthlər**: grouped background (`--bg`) → grouped kartlar (`--surface`) → yüksəldilmiş (`--surface-2`). Kölgə yox, qat rəngi ilə ayır. Yalnız sheet/popover-də `--shadow-pop`.
- **Materiallar**: yuxarı nav bar və alt toolbar `backdrop-filter: blur(20px) saturate(180%)` + `--material`. Köhnə PC-də ağır ola bilər: `.no-blur` sinfi ilə söndürülə bilməlidir (kassa kiosk rejimində söndür).
- **Radius**: kart 12px (`--r-card`), düymə 10px (`--r-control`), sheet 16px (`--r-sheet`), pill 999px. Apple "continuous corner" — CSS-də adi `border-radius` kifayətdir.
- **Ayırıcılar**: siyahı sətirləri arasında 0.5px hairline (`--separator`), sol tərəfdən 16px girintili (iOS inset grouped list).
- **Toxunma**: minimum 44px, kassada əsas düymələr 56px (`--touch`).
- **Kontrollar**: iOS segmented control, switch, stepper, inset grouped list, sheet (alt-dan açılan panel), action sheet (dağıdıcı əməliyyat təsdiqi), sidebar (iPadOS/macOS üslubunda admin naviqasiyası). Hamısı `components.md`-də.
- **İkonlar**: SF Symbols lisenziyası veb üçün icazə vermir. Onun əvəzinə **Lucide** (SVG, `stroke-width: 1.75`, 20px) — fayllar `public/icons/`-da, inline SVG kimi. Emoji ikon kimi istifadə olunmur.

## Ekran düzəni

### Kassa — 1366×768 və ya 1920×1080, toxunma

Satış **masa üzərindən** gedir. "Gözlət" (park) yoxdur: açıq sifariş masada qalır.

**Masalar ekranı (`/pos`)**: əvvəl "Floor" başlığı ilə zal masaları, sonda "Takeaway & staff" başlığı ilə iki xüsusi kart. Boş masa "Free", açıq masa `--accent-soft` fon + `--accent` kontur, sifariş nömrəsi, sətir sayı, cəm, neçə dəqiqə açıq olduğu. Staff kartı həmişə `--staff-soft` fonda, açıq olanda `--staff` kontur. Ekran 30 saniyədən bir özünü yeniləyir.

**Masanın sifariş ekranı (`/pos/tables/:id`)**:
```
┌─ ‹ Tables · Table 3 ──────────────────────── Shift open · Cashier · 14:32 ─┐
│ Segmented: Coffee | Cold | Cocktails | Desserts                             │
├──────────────────────────────────────────────┬──────────────────────────────┤
│ Məhsul şəbəkəsi (auto-fill, min 160px kart)  │ Table 3        Cancel order  │
│                                              │ Order #047 · opened 12 min   │
│                                              │ sətirlər + stepper           │
│                                              │ Total            18.40 ₼     │
│                                              │ [          Pay           ]   │
└──────────────────────────────────────────────┴──────────────────────────────┘
```
- Sağ panel 340–400px, həmişə görünür. Əsas düymə `--accent`, 56px, panelin altında.
- **Staff masası**: ödəniş yoxdur. Düymə "Record staff use", "Total" əvəzinə "Menu value", üstdə `--staff` rəngli qeyd. Bağlananda status `staff`, anbardan `reason='staff'` ilə düşür; gəlirə, satışa, mənfəətə heç vaxt daxil edilmir. Rəngi `--staff` (narıncı): kart fonu `--staff-soft`, düymə `.p-btn--staff`. Aylıq hesabat: `/reports/staff`.
- Ödəniş: sheet açılır → Cash / Card segmented → numpad → "Change" böyük rəqəm → "Confirm payment" → masalar ekranına qayıdır, bildiriş göstərir.
- Barkod skaner klaviatura kimi gəlir: fokus itirilməsin, ekranda görünməz input saxla.

### Giriş və smena (`/pos/login`, `/pos/shift/*`, `/setup`)
- Giriş (`.p-login`): solda saat + tarix + "Who's working?" + `.p-people` kartları, sağda PIN paneli (`pinPad()` — `src/screens/login.ts`). Altda "ERP login ›" (yalnız adminlər, PIN-dən sonra birbaşa `/admin`).
- Kassada user dəyişmək: yuxarı zolaqda ad düyməsi (`.p-user-btn`) → `switchUserSheet()` (eyni `pinPad`, `htmx`), uğurlu olanda `HX-Refresh`. Sinif adı `.p-switch-user` — `.p-switch` toggle üçündür, toqquşmasın.
- Digər qaranlıq ekranlar (`/setup`, smena) `.p-auth` konteynerdədir. Fiziki klaviatura PIN-də işləyir.
- Smena aç: böyük `.p-input--xl` məbləğ sahəsi. Bağla: Z-hesabat kartları + "Expected / Counted / Difference" (fərq canlı, 0 → yaşıl "Exact", əks halda qırmızı).
- Sifariş paneli altı: **Discount · Treat** (tinted, tam en) üstdə, **Pay** (filled, böyük) altda. Pəncərə `screens/discount.ts`: seg Percent % / Amount ₼ / Treat; faiz hazır düymələri (10, 20, 25, 50) + numpad (`[data-numpad]`); Treat — sətirlər − n +. Panel ikram dəyişəndə `hx-swap-oob` ilə yenilənir (paneldə miras qalan `hx-swap` qoyma — düymələrin hədəfini pozur). Az qalan stok: `.p-low` qırmızı qutu (`screens/low-stock.ts`).
- Ödəniş pəncərəsi (`screens/payment.ts`): cəm (endirimli), Cash / Card / Cash + Card seg, numpad (Cash: alınan pul → qalıq; Cash + Card: kart hissəsi → nağd hissə).
- POS yuxarı zolağı: `ERP` (yalnız admin) · `Cash out` (sheet, `screens/cash-out.ts`) · `Reports` · `Close shift` · (çap xətası varsa qırmızı `Printer: N not printed · Retry`) · `Shift #N` badge · ad (toxunanda user dəyişmək) · `Lock` · saat.
- Sifariş paneli: bara göndərilməmiş sətirdə `--warning` rəngli "N new"; Pay-in üstündə tinted "Send to bar · N new". Açıq masa kartında sahibinin adı.
- Close shift: yuxarıda "Print X report", açıq masalar üçün `.p-note` ("will move to the next shift"), altda iki düymə: `Close shift` (tinted) və `Hand over ›` (filled). Hand over ekranı: solda adlar, sağda `pinPad`.
- Çek preview (ERP → Settings): `.p-paper` — ağ kağız görünüşü, monospace, hər iki temada eyni (qəsdən).

### Admin / ERP (`/admin`)
- Çərçivə: `src/screens/admin/layout.ts` → `adminPage({ title, section, subtitle, actions, flash, body })`. Solda 220px sidebar (qruplar: Overview · Menu & stock · Café), altda "Open POS ›". Sağda Large Title + subtitle, sağ üstdə `actions` (düymə və ya gün/ay keçidi).
- Tema: kompüterin temasına tabedir (`data-theme` qoyulmur). Kassa isə həmişə qaranlıqdır.
- Dashboard: üstdə `statCard`-lar (Sales, Gross profit, Cash, Card, Open tables), "This month", növə görə, 7 günlük qrafik, Busy hours, "Profit by day" (`resultsTable`: Sales · Cost of goods · Staff use · Profit), iki sütunda "Top sellers today" və "Low stock".
- ERP naviqasiyası: `.p-admin` üzərində `hx-boost="true"` — linklər və formlar səhifəni yeniləmədən dəyişir; eyni səhifəyə qayıdanda scroll yerində qalır (`pos.js`). POS-a gedən link/form `hx-boost="false"` (POS-un öz teması var). Anchor (`#...`) ilə scroll etmə.
- Ekran ölçüsü: düzülüş hər ekranda eynidir (bölmələr alt-alta, məzmun ekranın bütün enini tutur — sabit max-width YOX, cədvəllər yer varsa genişlənir). Avtomatik böyütmə YOX (notebook və 24" monitor eyni 1920px-dir). Sidebar-da "Larger text" düyməsi: `html.is-large` → ERP `zoom:1.3`, brauzerin `localStorage`-ında (`erp-size`) yadda qalır, yəni hər kompüterdə ayrıca. Yan-yana yeni düzülüş ETMƏ.
- Aylıq hesabat: üstdə 5 `statCard` (Sales, Gross profit, Losses, Running costs, Net profit), itkilər bir sırada (Staff use, Waste, Stock counts), `.p-pl` mənfəət/zərər cədvəli (`.p-pl__sum`, `.p-pl__net`), Money, Day by day, Best sellers.
- `<select>` həmişə `.p-select` (tam rəngli fon — yarımşəffaf fonda Chromium açılan siyahını ağ göstərir).
- Formlar: `.p-form` kart, `.p-field` + `.p-input` / `.p-select`, on/off üçün `.p-check` + `.p-switch`. Cədvəl sətrində kiçik form: `.p-inline` + `.p-input--sm` + `.p-btn--sm`.
- Seçim çipləri (radio): `.p-choices` > `label.p-choice` > `input[type=radio]` + `span` — az seçimli yerlərdə (Cash out "What for") select əvəzinə.
- Axtarış: `searchBox()` — başlığın sağında ikon düymə, basanda sahəyə açılır; fokusda parlaq halqa yoxdur. Yeni şey yaratmaq: həmişə düymə → öz səhifəsi (New product, New item), açılan `<details>` ilə YOX.
- Silmə kimi geri dönməyən forma: `<form data-ask="Delete …?">` — `pos.js` təsdiq soruşur. Düymə `.p-btn--plain .p-btn--danger-text`.
- Pul: gələn = yaşıl (`.p-delta--plus`), gedən / borc = qırmızı (`.p-delta--minus`). Ay üzrə ekranlarda `monthSwitcher()` (`screens/admin/month.ts`).
- Formdan sonra 303 redirect və `?saved=` (yaşıl) / `?error=` (qırmızı) bildirişi; ERP-də bildiriş ekranın aşağısında çıxır.
- Boş vəziyyət həmişə `emptyState(title, text)` — nə görünəcəyini və necə əlavə ediləcəyini deyir.
- Cədvəllər `.p-table-wrap` kartında, rəqəm sütunları `.r` (sağa, tabular-nums). Gizli/ləğv sətir `.is-muted`.
- Status badge-ləri: Paid `--ready`, Open `--accent`, Staff use `--staff`, Cancelled/Sold out/stok 0-dan aşağı `--danger`, Low `--wait`.
- Mənfəət kartı: `statCard('Gross profit', ..., profitNote(summary))` — marja % və maya dəyəri; maya dəyəri olmayan satılmış məhsul varsa xəbərdarlıq. Marja/maya dəyəri olmayan (natamam) məhsul `--wait` badge.
- Xammal miqdarı həmişə `formatQty(qty, unit)` ilə (`src/logic/units.ts`): 2400 g → "2.4 kg". Stok xanası `stockBadge()` (`screens/admin/ingredients.ts`).
- Bir sətirdə iki ayrı əməliyyat (Save və Remove) varsa — iki ayrı `<form>`; eyni adlı sahəni düymə ilə təkrarlama.

### Sifariş lövhəsi (`/lovhe`, ikinci ekran üçün)
Həmişə qaranlıq. Sifariş nömrələri böyük (`.t-large-title` və ya 64px), iki sütun: **Preparing** / **Ready**. Hazır olan `--success`.

## Mətn (copy)

- Azərbaycanca: hər ingiliscə mətnin qarşılığı `src/lang/az.ts`-ə yazılır (sentence case, qısa; dəyərə şəkilçi yapışdırma: "yazan: {0}"). Yeni ekranı 1366×768-də hər iki dildə yoxla — Azərbaycanca sözlər uzundur.
- Ekran dili: **İngilis dili**, sadə və qısa, sentence case ("Record staff use", "Cancel order" — "Cancel Order" yox). Düymə = fel: "Pay", "Confirm payment", "Cancel order", "Save", "Print receipt".
- Kodda şərhlər Azərbaycan dilində qala bilər; istifadəçinin gördüyü hər mətn ingiliscədir.
- Pul: `18.40 ₼` (nöqtə onluq ayırıcı, boşluq, manat işarəsi). Minliklər: `1,240.50 ₼`. Server və brauzerdə `azn()` funksiyası (`src/logic/money.ts`, `public/js/pos.js`) — `Intl`-ə güvənmə.
- Tarix/saat: `18 Nov 2026`, `14:32` (24 saat).
- Sifariş nömrəsi: `#047` (3 rəqəm, gündəlik sıfırlanır).
- Xəta mesajı nə olduğunu və nə etməli olduğunu deyir: "Printer not connected. Check the cable and try again." Üzr istəmə ("Sorry"), texniki kod göstərmə.
- Status sözləri: Free · Open · Paid · Staff use · Cancelled · Low stock · Sold out.

## Etmə

- Bənövşəyi-mavi qradiyent, neon parıltı, ulduzlu fon şəkli, emoji.
- Ağ mətn `--accent` üzərində kiçik ölçüdə — `--on-accent` istifadə et.
- Rəngi tək məna daşıyıcısı kimi: status həmişə söz + rəng (+ nöqtə/ikon).
- Hər elementə kölgə və radius: kart yalnız qruplaşdırmaq lazım olanda.
- Xarici şəbəkə sorğusu (font, CDN, analitika).

## Yoxlama

Ekran hazır olanda: hər iki temada aç, 1366×768-də yoxla, yalnız klaviatura ilə (Tab) bütün düymələrə çatılırmı bax, mətn kontrastı 4.5:1 (tokenlər bunu ödəyir — öz rəngini əlavə etsən yoxla).
