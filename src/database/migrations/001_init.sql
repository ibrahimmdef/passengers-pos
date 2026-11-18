-- Money is stored in qepik (INTEGER): 4.50 ₼ = 450.

CREATE TABLE categories (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE,
  sort  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE products (
  id           INTEGER PRIMARY KEY,
  category_id  INTEGER NOT NULL REFERENCES categories(id),
  name         TEXT NOT NULL,
  sku          TEXT UNIQUE,
  price        INTEGER NOT NULL CHECK (price >= 0),
  active       INTEGER NOT NULL DEFAULT 1,
  track_stock  INTEGER NOT NULL DEFAULT 0,
  stock_qty    INTEGER NOT NULL DEFAULT 0,
  image        TEXT,
  sort         INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX products_category ON products(category_id, sort);

CREATE TABLE users (
  id       INTEGER PRIMARY KEY,
  name     TEXT NOT NULL,
  role     TEXT NOT NULL CHECK (role IN ('admin', 'cashier')),
  pin_hash TEXT,
  active   INTEGER NOT NULL DEFAULT 1
);

-- kind: dine_in (floor table), takeaway, staff (staff consumption — not paid, only reduces stock)
CREATE TABLE tables (
  id      INTEGER PRIMARY KEY,
  name    TEXT NOT NULL UNIQUE,
  kind    TEXT NOT NULL DEFAULT 'dine_in' CHECK (kind IN ('dine_in', 'takeaway', 'staff')),
  sort    INTEGER NOT NULL DEFAULT 0,
  active  INTEGER NOT NULL DEFAULT 1
);

-- status: open (on the table), paid, staff (closed as staff use), void (cancelled)
CREATE TABLE orders (
  id             INTEGER PRIMARY KEY,
  table_id       INTEGER NOT NULL REFERENCES tables(id),
  business_date  TEXT NOT NULL,              -- 2026-11-18
  day_no         INTEGER NOT NULL,           -- #047, restarts at 1 every day
  status         TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'staff', 'void')),
  user_id        INTEGER REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  paid_at        TEXT,
  subtotal       INTEGER NOT NULL DEFAULT 0,
  discount       INTEGER NOT NULL DEFAULT 0,
  total          INTEGER NOT NULL DEFAULT 0,
  payment_method TEXT CHECK (payment_method IN ('cash', 'card')),
  cash_received  INTEGER,
  change_given   INTEGER,
  UNIQUE (business_date, day_no)
);
CREATE INDEX orders_status ON orders(status);
-- at most one open order per table
CREATE UNIQUE INDEX orders_one_open_per_table ON orders(table_id) WHERE status = 'open';
CREATE INDEX orders_paid_at ON orders(paid_at);

CREATE TABLE order_items (
  id          INTEGER PRIMARY KEY,
  order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id  INTEGER NOT NULL REFERENCES products(id),
  name        TEXT NOT NULL,                 -- name at the time of sale
  unit_price  INTEGER NOT NULL,              -- price at the time of sale
  qty         INTEGER NOT NULL CHECK (qty > 0),
  UNIQUE (order_id, product_id)
);

-- stock moves: + incoming, - sale/waste
CREATE TABLE stock_moves (
  id          INTEGER PRIMARY KEY,
  product_id  INTEGER NOT NULL REFERENCES products(id),
  qty_delta   INTEGER NOT NULL,
  reason      TEXT NOT NULL CHECK (reason IN ('sale', 'staff', 'purchase', 'waste', 'adjust')),
  order_id    INTEGER REFERENCES orders(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE INDEX stock_moves_product ON stock_moves(product_id, created_at);
