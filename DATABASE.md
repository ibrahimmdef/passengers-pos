# Baza sxemi (SQLite)

Bütün məlumat **bir fayldadır**: `data/passengers.db` (yanında `-wal` və `-shm` köməkçi faylları da olur; onları silməyin).
Bu sənəd 015-ci migration-a qədərki sxemi göstərir. Sxem yalnız `src/database/migrations/NNN_*.sql` faylları ilə dəyişir.

---

## Əllə dəyişmək olarmı? Olar, amma qaydası ilə

### Necə açmalı
- **Qrafik proqram (tövsiyə):** *DB Browser for SQLite*: `sudo apt install sqlitebrowser`. Faylı açırsınız, cədvəllərə baxırsınız, xananı redaktə edirsiniz, sonra **Write Changes** basırsınız.
- **Terminal:** `sudo apt install sqlite3`, sonra `sqlite3 data/passengers.db`. Açan kimi bu əmri yazın: `PRAGMA foreign_keys = ON;`. Proqram bu yoxlamanı həmişə açıq saxlayır, terminalda isə o özü açılmır.

### Hər dəfə bu ardıcıllıqla
1. **Əvvəl backup:** `npm run backup`. Səhv etsəniz, `npm run restore` ilə geri qaytarırsınız.
2. **Proqramı dayandırın:** `sudo systemctl stop passengers`. Kassa açıq ikən dəyişsəniz, proqram eyni anda yaza bilər.
3. Dəyişikliyi edin və yadda saxlayın (Write Changes / terminalda avtomatik yazılır).
4. **Proqramı başladın:** `sudo systemctl start passengers`.

### Bilməli olduğunuz qaydalar
- **Pul həmişə qəpikdir**: 4.50 ₼ bazada `450` kimi yazılır. Bazada nöqtəli rəqəm yoxdur.
- **Stoku birbaşa `stock_qty` ilə dəyişməyin.** Stok hərəkətlərin cəmidir. Saymanı ERP-dəki **Counted** forması ilə edin (o, `adjust` hərəkəti yazır). Rəqəmi bazada əllə dəyişsəniz, tarixçə ilə uyğun gəlməz.
- **Bağlanmış çekin pulunu bazada dəyişməyin.** ERP → Sales → çek → **Fix payment / Refund** istifadə edin. Onlar smenanın nağdını da yenidən hesablayır.
- **Silmək əvəzinə gizlədin:** `active = 0`. Satılmış məhsulu, istifadəçini və s. silsəniz, köhnə çeklər xəta verər (foreign key buna imkan verməyəcək).
- **Bu cədvələ toxunmayın:** `schema_migrations`.
- **Cədvəl/sütun əlavə etməyin.** Sxem dəyişikliyi yalnız yeni migration faylı ilə edilir, yoxsa növbəti yeniləmədə uyğunsuzluq olar.
- **Tarixlər mətndir:** `2026-11-20` və ya `2026-11-20 14:35:00` (Bakı vaxtı). **İş günü** 02:00-da bitir: gecə 01:30-da olan satış bir əvvəlki günə aiddir (`business_date`).

**Rahat dəyişmək olar:** məhsulun adı, qiyməti, `sku`, kateqoriyası; masa adları; tədarükçü adı/telefonu; xərcin qeydi, tarixi, məbləği; istifadəçi adı; `settings`.

### Faydalı sorğular
```sql
-- Bir günün ödənilmiş çekləri
SELECT day_no, total/100.0 AS azn, cash_amount, card_amount FROM orders
WHERE business_date = '2026-11-19' AND status = 'paid' ORDER BY day_no;

-- Məhsulun qiymətini dəyişmək (5.80 ₼) — köhnə çeklər dəyişmir
UPDATE products SET price = 580 WHERE name = 'Latte';

-- Səhv yazılmış xərcin məbləğini düzəltmək
UPDATE expenses SET amount = 1250 WHERE id = 57;
```

---

## Cədvəllər

**İşarələr:** **PK** = əsas açar (id) · **→** = başqa cədvələ bağlantı · *qəpik* = pul (450 = 4.50 ₼).

### Menyu

**categories**: kateqoriyalar (Coffee, Desserts…)
| sütun | nə |
|---|---|
| id | PK |
| name | ad (təkrarsız) |
| sort | sıra |
| active | 1 = görünür, 0 = gizli |

**products**: məhsullar və sayılan mallar
| sütun | nə |
|---|---|
| id | PK |
| category_id | → categories |
| name | ad |
| sku | kod (CF-09), təkrarsız |
| price | satış qiyməti, *qəpik* |
| active | 1 = menyuda, 0 = gizli |
| track_stock | 1 = ədədlə sayılır (desert, Coca-Cola), 0 = reseptlə |
| stock_qty | qalan ədəd (yalnız `track_stock = 1`) |
| unit_cost | bir ədədin maya dəyəri, *qəpik* |
| image, sort | şəkil, sıra |

**ingredients**: xammal (dən, süd, stəkan…)
| sütun | nə |
|---|---|
| id | PK |
| name | ad |
| unit | `g` / `ml` / `pcs` |
| stock_qty | qalan miqdar (mənfi ola bilər) |
| low_level | bu rəqəmə düşəndə "Low" |
| cost_per_1000 | 1000 vahidin dəyəri, *qəpik* (1 kq dən = 5000 → 50 ₼/kq) |
| active | 1 = istifadədə |

**recipe_items**: resept: bir porsiya nə qədər xammal işlədir
| sütun | nə |
|---|---|
| product_id | → products (PK-nın hissəsi) |
| ingredient_id | → ingredients (PK-nın hissəsi) |
| qty | miqdar (`unit` ilə: 18 g, 220 ml, 1 pcs) |

### Satış

**tables**: masalar
| sütun | nə |
|---|---|
| id | PK |
| name | ad (təkrarsız) |
| kind | `dine_in` (zal) / `takeaway` / `staff`. Takeaway bir neçə ola bilər (Wolt, Bolt…), ən azı biri qalır; Staff yalnız bir |
| sort, active | sıra, görünür/gizli |
| area_id | → table_areas (yalnız `dine_in` masa üçün; Takeaway/Staff-da boş) |

**table_areas**: masaların yeri — Floor, Terrace… (`id`, `name` təkrarsız, `sort`). Kassada hər yer ayrıca başlıq altında görünür.

**orders**: çeklər
| sütun | nə |
|---|---|
| id | PK |
| table_id | → tables |
| business_date | iş günü (02:00-da bitir) |
| day_no | günün çek nömrəsi (#047) |
| status | `open` / `paid` / `staff` (ödənişsiz, işçi) / `void` (ləğv) |
| user_id | kim açıb → users |
| closed_by | kim bağlayıb (pulu alıb) → users |
| shift_id | → shifts |
| created_at, paid_at | açılış / bağlanış vaxtı |
| subtotal | menyu qiyməti ilə cəm (ikramsız), *qəpik* |
| discount | çıxılan endirim, *qəpik* |
| discount_percent | endirim % (0 = yox) |
| discount_fixed | kassirin yazdığı sabit ₼ endirim |
| total | ödənilən = subtotal − discount |
| cash_amount, card_amount | nağd və kartla hissə. **Pul cəmləri həmişə bunlarla hesablanır** |
| payment_method | `cash` / `card` (split olanda `card` yazılır, ona baxmayın) |
| cash_received, change_given | verilən nağd, qaytarılan qalıq |
| refunded_at, refunded_amount, refunded_cash, refund_note, refunded_by | qaytarma (Refund) məlumatı |

**order_items**: çekin sətirləri
| sütun | nə |
|---|---|
| id | PK |
| order_id | → orders |
| product_id | → products |
| name, unit_price | satış anındakı ad və qiymət (sonra dəyişmir) |
| qty | say |
| treat_qty | neçəsi ikramdır (pulsuz) |
| sent_qty | neçəsi bara göndərilib |
| unit_cost | bir ədədin maya dəyəri, çek bağlananda dondurulur |

**shifts**: smenalar
| sütun | nə |
|---|---|
| id | PK |
| opened_at, opened_by | açılış vaxtı, kim → users |
| opening_cash | başlanğıc nağd, *qəpik* |
| closed_at, closed_by | bağlanış |
| expected_cash | gözlənilən nağd (başlanğıc + nağd satış − Cash out) |
| counted_cash | sayılan nağd (NULL = özü 02:00-da bağlanıb, sayılmayıb) |
| note | qeyd |

### Stok hərəkətləri (stok yalnız bunlarla dəyişir)

**stock_moves**: sayılan malların hərəkəti
| sütun | nə |
|---|---|
| id | PK |
| product_id | → products |
| qty_delta | +gəldi / −getdi |
| reason | `sale`, `staff`, `purchase` (mal qəbulu), `waste` (xarab), `adjust` (sayım fərqi) |
| cost | dəyər, *qəpik* (alış = ödənilən, waste/sayım = itən dəyər) |
| order_id | → orders (satış/staff/ləğv) |
| bill_id | → supplier_bills (mal qəbulu) |
| note, created_at | qeyd, vaxt |

**ingredient_moves**: xammalın hərəkəti. Sütunları `stock_moves` ilə eynidir, `product_id` əvəzinə `ingredient_id` → ingredients.

Qayda: **stok = hərəkətlərin cəmi**. Ona görə keçmiş istənilən günün stoku hesablanır (ERP → Usage & stock history). Başlanğıc qalıq `adjust` + qeyd `Starting stock` (cost 0) ilə yazılır. Stoku əllə dəyişsəniz, mütləq hərəkət sətri də əlavə edin.

**cost_history**: maya dəyərinin tarixçəsi (keçmiş günün anbar dəyəri o günün qiyməti ilə)
| sütun | nə |
|---|---|
| id | PK |
| kind | `ingredient` / `product` |
| item_id | → ingredients.id və ya products.id |
| cost | xammal: qəpik / 1000 vahid; məhsul: qəpik / ədəd |
| changed_at | nə vaxtdan |

Trigger-lərlə **özü dolur** (`cost_per_1000` və ya `unit_cost` dəyişəndə) — əllə yazmağa ehtiyac yoxdur.

### Pul və xərclər

**expenses**: çıxan pul (bütün xərclər)
| sütun | nə |
|---|---|
| id | PK |
| date | ödəniş tarixi (hansı aya düşdüyünü bu təyin edir) |
| amount | *qəpik*, > 0 |
| category | `supplies` (Market), `repairs`, `extra`, `other`, `salaries`, `bills`, `suppliers`, köhnə `rent`/`utilities` və ya öz növünüzün adı |
| note | qeyd |
| paid_from | `drawer` (POS Cash out), `cash`, `bank` |
| shift_id | → shifts (yalnız `drawer` olanda, mütləq) |
| supplier_id | → suppliers (tədarükçüyə ödəniş) |
| payroll_id | → payroll (maaş/bill ödənişi) |
| person_id, created_by | → users |

**expense_types**: öz xərc növləriniz (`name`, `active`).

**payroll**: aylıq ödənişlər siyahısı
| sütun | nə |
|---|---|
| id | PK |
| name | ad (Aysel, Rent…) |
| kind | `salary` / `bill` |
| monthly | son məbləğ (köhnə). Əsl məbləğ `payroll_amounts`-dadır |
| active | 1 = siyahıda |

**payroll_amounts**: məbləğ tarixçəsi (artım bu aydan keçərli)
| sütun | nə |
|---|---|
| payroll_id | → payroll (PK-nın hissəsi) |
| from_month | `2026-11` ayından etibarən (PK-nın hissəsi) |
| monthly | məbləğ, *qəpik* (0 = siyahıdan çıxıb) |

**money_moves**: kassa və bankda satış və xərc olmayan pul hərəkətləri (ERP → Cash & bank)
| sütun | nə |
|---|---|
| id | PK |
| date | iş günü |
| account | `cash` / `bank` |
| amount | *qəpik*, + girdi / − çıxdı |
| kind | `count` (sayım fərqi: sayılan − hesablanan), `transfer` (kassa ↔ bank, iki sətir), `owner` (sahibkar götürdü −/qoydu +; xərc deyil), `refund` (bağlı smenanın çekinin qaytarılması) |
| note | qeyd |
| pair_id | transfer-in o biri sətri |
| order_id | → orders (refund) |
| created_by, created_at | kim, nə vaxt |

**Kassa qalığı** = nağd satış (`orders.cash_amount`) + smena bağlananda siyirmə fərqi (`counted_cash − expected_cash`) − nağd xərclər (`paid_from` = `drawer`/`cash`) ± `money_moves` (cash).
**Bank qalığı** = kart satışı (`card_amount`) − bank xərcləri ± `money_moves` (bank).

### Tədarükçülər

**suppliers**: `id`, `name`, `phone`, `note`, `active`.

**supplier_items**: tədarükçü nə gətirir: `supplier_id` → suppliers; `ingredient_id` **və ya** `product_id` (ikisindən biri dolu olur).

**supplier_bills**: gələn mal = borc
| sütun | nə |
|---|---|
| id | PK |
| supplier_id | → suppliers |
| date | tarix |
| amount | malın dəyəri, *qəpik* |
| note, created_by | qeyd, kim |

**Borc** = `supplier_bills.amount` cəmi − həmin tədarükçünün `expenses` (category `suppliers`) cəmi.

### Sistem

**users**: giriş edən şəxslər
| sütun | nə |
|---|---|
| id | PK |
| name | ad |
| role | `admin` / `cashier` |
| pin_hash | PIN-in şifrələnmiş forması. **Əllə yazmaq olmaz**, PIN-i ERP → Users-də dəyişin |
| active | 1 = girə bilir |

**sessions**: açıq girişlər (`user_id`, `last_seen`). Silsəniz, hamı yenidən giriş edər.

**settings**: açar–dəyər
| açar | dəyər |
|---|---|
| printBar, printReceipt, printReports | `1` / `0` |
| paperChars | `48` (80 mm) / `32` (58 mm) |
| receiptHeader, receiptFooter | çekin başlığı və sonu |
| receiptPrinterMode / receiptPrinterTarget | `preview` / `device` (`/dev/usb/lp0`) / `network` (`IP:9100`) |
| barPrinterMode / barPrinterTarget | eyni, və ya `same` (çek printeri) |
| hiddenMenu | ERP menyusunda gizlədilən bölmələr, vergüllə: `usage,log` |

Yazılmayan açar standart dəyəri alır. Bunları ERP → Settings-dən dəyişmək daha rahatdır.

**print_jobs**: çap növbəsi: `kind` (`bar`, `receipt`, `bill` (ödənişdən əvvəl hesab çeki), `x_report`, `z_report`, `test`), `status` (`pending` / `printed` / `failed`), `body`, `error`, `attempts`.

**change_log**: kim nəyi dəyişib (ERP → Change log)
| sütun | nə |
|---|---|
| id | PK |
| at | vaxt |
| user_id | → users |
| area | səhifə (Products, Expenses, POS…) |
| action | nə edildi ("Product saved") |
| detail | nə dəyişdi: `price: 5.80 ₼ → 6.00 ₼` (PIN heç vaxt yazılmır) |

Bazanı əllə dəyişəndə bura heç nə yazılmır — istəsəniz özünüz bir sətir əlavə edin.

**schema_migrations**: hansı migration-ların tətbiq olunduğu. **Toxunmayın.**

---

## Bağlantılar (qısa xəritə)

```
categories ─< products ─< recipe_items >─ ingredients
                 │                            │
                 ├─< order_items >─ orders     ├─< ingredient_moves
                 └─< stock_moves               │
tables ─< orders >─ shifts ─< expenses >─ payroll ─< payroll_amounts
users  ─< orders / shifts / expenses / sessions
suppliers ─< supplier_bills ─< stock_moves / ingredient_moves (bill_id)
suppliers ─< supplier_items >─ ingredients / products
suppliers ─< expenses (ödənişlər)
table_areas ─< tables
orders ─< money_moves (refund) · users ─< change_log
ingredients / products ─< cost_history (kind + item_id)
```
`A ─< B` = bir A-ya çox B bağlıdır.
