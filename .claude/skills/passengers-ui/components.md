# Passengers — komponent reseptləri

Hamısı `tokens.css` dəyişənləri ilə. Sinif prefiksi `p-`. Komponent CSS-i layihədə `public/css/components.css`-də saxlanılır; burada olmayan komponent lazım olsa, eyni üslubda əlavə et və bu fayla qeyd et.

## Button
```html
<button class="p-btn p-btn--filled">Ödə</button>
<button class="p-btn p-btn--tinted">Gözlət</button>
<button class="p-btn p-btn--plain">Ləğv et</button>
<button class="p-btn p-btn--destructive">Çeki sil</button>
```
```css
.p-btn{display:inline-flex;align-items:center;justify-content:center;gap:var(--s2);min-height:var(--touch-min);padding:0 var(--s5);border:0;border-radius:var(--r-control);font:600 17px/1 var(--font-sans);cursor:pointer;transition:transform .12s var(--ease),opacity .12s}
.p-btn:active{transform:scale(.97);opacity:.85}
.p-btn--filled{background:var(--accent);color:var(--on-accent)}
.p-btn--tinted{background:var(--accent-soft);color:var(--accent)}
.p-btn--plain{background:transparent;color:var(--accent)}
.p-btn--destructive{background:var(--danger);color:var(--on-danger)}
.p-btn--lg{min-height:var(--touch);border-radius:var(--r-card);font-size:19px}
.p-btn--block{width:100%}
.p-btn:disabled{opacity:.4;pointer-events:none}
```
Ekranda bir dənə `--filled` olsun (əsas əməliyyat). Dağıdıcı əməliyyat həmişə action sheet ilə təsdiq olunur.

## Segmented control (kateqoriyalar, Nağd/Kart)
```html
<div class="p-seg" role="tablist">
  <button role="tab" aria-selected="true">Kofe</button>
  <button role="tab">Soyuq</button>
  <button role="tab">Desert</button>
</div>
```
```css
.p-seg{display:inline-flex;padding:2px;gap:2px;background:var(--fill);border-radius:9px}
.p-seg button{min-height:40px;padding:0 var(--s5);border:0;border-radius:7px;background:transparent;color:var(--label);font:500 15px/1 var(--font-sans);cursor:pointer}
.p-seg button[aria-selected="true"]{background:var(--surface);font-weight:600;box-shadow:0 3px 8px rgba(0,0,0,.12),0 0 0 .5px rgba(0,0,0,.04)}
```
Qaranlıq temada seçilmiş seqment `--surface-2`.

## Product tile (kassa şəbəkəsi)
```html
<button class="p-tile" aria-pressed="false" hx-post="/kassa/add/12" hx-target="#order">
  <img class="p-tile__img" src="/static/products/flat-white.webp" alt="">
  <span class="p-tile__name">Flat White</span>
  <span class="p-tile__price num">5,50 ₼</span>
  <span class="p-tile__qty num">2</span>
</button>
```
```css
.p-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:var(--s3)}
.p-tile{position:relative;display:grid;gap:var(--s1);padding:var(--s3);text-align:left;border:0;border-radius:var(--r-card);background:var(--surface);color:var(--label);cursor:pointer;transition:transform .12s var(--ease)}
.p-tile:active{transform:scale(.97)}
.p-tile__img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px;background:var(--fill)}
.p-tile__name{font:600 16px/21px var(--font-sans)}
.p-tile__price{font:400 15px/20px var(--font-sans);color:var(--label-2)}
.p-tile__qty{display:none;position:absolute;top:var(--s2);right:var(--s2);min-width:26px;height:26px;padding:0 7px;place-items:center;border-radius:var(--r-pill);background:var(--accent);color:var(--on-accent);font:700 14px/1 var(--font-sans)}
.p-tile[aria-pressed="true"]{box-shadow:0 0 0 2px var(--accent)}
.p-tile[aria-pressed="true"] .p-tile__qty{display:grid}
.p-tile[aria-disabled="true"]{opacity:.4}
```
Şəkil yoxdursa `.p-tile__img` göstərilmir; kart sadəcə ad + qiymət olur. Şəkillər kiçik `.webp` (≤40 KB).

## Inset grouped list (sifariş sətirləri, ayarlar, anbar)
```html
<ul class="p-list">
  <li class="p-row">
    <div class="p-row__main"><span class="t-headline">Flat White</span><span class="t-footnote t-secondary">Yulaf südü</span></div>
    <div class="p-stepper">…</div>
    <span class="p-row__end num">11,00 ₼</span>
  </li>
</ul>
```
```css
.p-list{list-style:none;margin:0;padding:0;background:var(--surface);border-radius:var(--r-card);overflow:hidden}
.p-row{display:flex;align-items:center;gap:var(--s3);min-height:var(--touch-min);padding:var(--s3) var(--s4);position:relative}
.p-row + .p-row::before{content:"";position:absolute;top:0;left:var(--s4);right:0;border-top:.5px solid var(--separator)}
.p-row__main{flex:1;min-width:0;display:grid}
.p-row__end{color:var(--label);font-weight:500}
.p-section-title{margin:var(--s6) var(--s4) var(--s2);font:400 13px/18px var(--font-sans);text-transform:uppercase;color:var(--label-2)}
```

## Stepper (miqdar)
```html
<div class="p-stepper"><button aria-label="Remove one">−</button><span class="num">2</span><button aria-label="Add one">+</button></div>
```
```css
.p-stepper{display:inline-flex;align-items:center;background:var(--fill);border-radius:9px}
.p-stepper button{width:44px;height:36px;border:0;background:transparent;color:var(--label);font:500 20px/1 var(--font-sans);cursor:pointer}
.p-stepper span{min-width:24px;text-align:center;font-weight:600}
```

## Order panel (masanın sağ paneli)
- `.p-order` = `--surface` fon, `border-left: .5px solid var(--separator)`, flex sütun.
- Başlıq: masa adı `.t-title1` + altında `.t-footnote t-secondary` "Order #047 · opened 12 min ago".
- Ortada `.p-list` (scroll), altda sabit blok: Subtotal / Discount sətirləri `.t-subhead`, sonra **Total** — məbləğ `font: 700 40px/1 var(--font-display)`, sonra tam enli `Pay` filled lg (Staff masasında `Record staff use`).

## Sheet (ödəniş, məhsul modifikatoru)
```css
.p-sheet-backdrop{position:fixed;inset:0;background:rgba(8,2,42,.4)}
.p-sheet{position:fixed;left:50%;bottom:0;transform:translateX(-50%);width:min(560px,100%);max-height:90vh;overflow:auto;background:var(--surface);border-radius:var(--r-sheet) var(--r-sheet) 0 0;box-shadow:var(--shadow-pop);padding:var(--s2) var(--s5) var(--s6);animation:p-up .35s var(--ease)}
.p-sheet::before{content:"";display:block;width:36px;height:5px;margin:0 auto var(--s4);border-radius:3px;background:var(--fill-strong)}
@keyframes p-up{from{transform:translate(-50%,100%)}}
```
Ödəniş sheet-i: başlıq "Payment · Table 3" → segmented Cash/Card → numpad → "Change" sətri `--success` rəngində böyük rəqəm → `Confirm payment` filled lg.

## Numpad
```css
.p-numpad{display:grid;grid-template-columns:repeat(3,1fr);gap:var(--s2)}
.p-key{height:var(--touch);border:0;border-radius:var(--r-card);background:var(--fill);color:var(--label);font:500 26px/1 var(--font-display);cursor:pointer}
.p-key:active{background:var(--fill-strong)}
.p-quick{display:grid;grid-template-columns:repeat(4,1fr);gap:var(--s2)} /* Exact · 5.00 ₼ · 10.00 ₼ · 20.00 ₼ · 50.00 ₼ tinted düymələr */
```
Ekran: sağa düzlənmiş `font: 700 48px/1 var(--font-display)` məbləğ, üstündə `.t-footnote t-secondary` "Received".

## Status badge
```html
<span class="p-badge p-badge--ready">Ready</span>
```
```css
.p-badge{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px;border-radius:var(--r-pill);font:600 13px/1 var(--font-sans);background:var(--fill);color:var(--label)}
.p-badge::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
.p-badge--ready{color:var(--success)}
.p-badge--wait{color:var(--warning)}
.p-badge--danger{color:var(--danger)}
.p-badge--accent{color:var(--accent)}
```

## Text field
```css
.p-field{display:grid;gap:6px}
.p-field label{font:400 13px/18px var(--font-sans);color:var(--label-2);padding-left:var(--s4)}
.p-input{height:var(--touch-min);padding:0 var(--s4);border:0;border-radius:var(--r-control);background:var(--fill);color:var(--label);font:400 17px/1 var(--font-sans)}
.p-input::placeholder{color:var(--label-3)}
.p-field--error .p-input{box-shadow:inset 0 0 0 1.5px var(--danger)}
.p-field__error{font:400 13px/18px var(--font-sans);color:var(--danger);padding-left:var(--s4)}
```

## Switch
```css
.p-switch{appearance:none;width:51px;height:31px;border-radius:var(--r-pill);background:var(--fill-strong);position:relative;cursor:pointer;transition:background .2s}
.p-switch::after{content:"";position:absolute;top:2px;left:2px;width:27px;height:27px;border-radius:50%;background:#fff;box-shadow:0 3px 8px rgba(0,0,0,.15);transition:transform .25s var(--ease)}
.p-switch:checked{background:var(--success)}
.p-switch:checked::after{transform:translateX(20px)}
```

## Navigation bar (yuxarı)
```css
.p-navbar{position:sticky;top:0;z-index:10;display:flex;align-items:center;gap:var(--s4);height:56px;padding:0 var(--s5);background:var(--material);backdrop-filter:blur(20px) saturate(180%);border-bottom:.5px solid var(--separator)}
.no-blur .p-navbar{backdrop-filter:none;background:var(--surface)}
```
Solda loqo (28px hündürlük), ortada `.t-headline` ekran adı, sağda kassir adı, smena statusu badge, saat `.num`.

## Sidebar (admin)
```css
.p-sidebar{width:240px;padding:var(--s3) var(--s2);background:var(--surface-2);border-right:.5px solid var(--separator)}
.p-sidebar a{display:flex;align-items:center;gap:var(--s3);min-height:36px;padding:0 var(--s3);border-radius:8px;color:var(--label);text-decoration:none;font:400 15px/1 var(--font-sans)}
.p-sidebar a[aria-current="page"]{background:var(--accent-soft);color:var(--accent);font-weight:600}
.p-sidebar h6{margin:var(--s4) var(--s3) var(--s1);font:600 11px/1 var(--font-sans);text-transform:uppercase;letter-spacing:.06em;color:var(--label-2)}
```

## Stat card (dashboard)
```html
<div class="p-stat">
  <span class="t-footnote t-secondary">Sales today</span>
  <span class="p-stat__value num">1 240,00 ₼</span>
  <span class="p-stat__delta p-stat__delta--up num">▲ 12% vs yesterday</span>
</div>
```
```css
.p-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:var(--s3)}
.p-stat{display:grid;gap:var(--s1);padding:var(--s4);background:var(--surface);border-radius:var(--r-card)}
.p-stat__value{font:700 28px/34px var(--font-display)}
.p-stat__delta{font:500 13px/18px var(--font-sans)}
.p-stat__delta--up{color:var(--success)}
.p-stat__delta--down{color:var(--danger)}
```
Qrafiklər: inline SVG, xətt `--accent` 2px, sahə `--accent-soft`, grid `--separator`, mətnlər `--label-2`. Kitabxana lazımdırsa, yalnız lokal saxlanılmış yüngül bir şey (uPlot), CDN-dən yox.

## Table (admin)
```css
.p-table-wrap{background:var(--surface);border-radius:var(--r-card);overflow-x:auto}
.p-table{width:100%;border-collapse:collapse;font:400 15px/20px var(--font-sans)}
.p-table th{text-align:left;padding:var(--s3) var(--s4);font:600 13px/18px var(--font-sans);color:var(--label-2);border-bottom:.5px solid var(--separator)}
.p-table td{padding:var(--s3) var(--s4);border-bottom:.5px solid var(--separator)}
.p-table tr:last-child td{border-bottom:0}
.p-table .r{text-align:right;font-variant-numeric:tabular-nums}
.p-table tbody tr:hover{background:var(--surface-2)}
```

## Order board (/lovhe)
`data-theme="dark"` məcburi. İki sütun "Preparing" / "Ready" (`.t-title2 t-secondary` başlıq). Nömrələr `font: 700 72px/1 var(--font-display)` tabular, hazır olanlar `--success`, yeni hazır olan 3 saniyə `opacity` pulsasiyası (reduced-motion-da yox).

## Action sheet (təsdiq)
Dağıdıcı əməliyyat üçün: alt-dan sheet, başlıq sualı `.t-footnote t-secondary` mərkəzdə ("Cancel #047 on Table 3? This can’t be undone."), sonra `Cancel order` qırmızı mətnli plain düymə və ayrıca `Keep order` düyməsi. Brauzerin `confirm()`-i istifadə olunmur.
