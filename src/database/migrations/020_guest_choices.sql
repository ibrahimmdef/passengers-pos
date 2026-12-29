-- Lemonade: the recipe is fixed (sparkling water, lemon), but the guest chooses the syrups.
--   products.choose_count / choose_qty  how many are chosen (0 = nothing) and how much of each (ml)
--   product_choices                     which ingredients can be chosen for the product
--   order_item_choices                  what was chosen for an order line (total per one portion)
--   order_items.choice                  "Kiwi 25 ml + Mango 25 ml" — one line per combination
ALTER TABLE products ADD COLUMN choose_count INTEGER NOT NULL DEFAULT 0 CHECK (choose_count >= 0);
ALTER TABLE products ADD COLUMN choose_qty INTEGER NOT NULL DEFAULT 0 CHECK (choose_qty >= 0);

CREATE TABLE product_choices (
  product_id     INTEGER NOT NULL REFERENCES products(id),
  ingredient_id  INTEGER NOT NULL REFERENCES ingredients(id),
  PRIMARY KEY (product_id, ingredient_id)
);

-- One order could hold a product only once; now once per combination. SQLite can't change
-- a UNIQUE rule, so the table is copied (nothing else points at order_items yet).
CREATE TABLE order_items_new (
  id          INTEGER PRIMARY KEY,
  order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id  INTEGER NOT NULL REFERENCES products(id),
  name        TEXT NOT NULL,                 -- name at the time of sale
  unit_price  INTEGER NOT NULL,              -- price at the time of sale
  qty         INTEGER NOT NULL CHECK (qty > 0),
  unit_cost   INTEGER,
  sent_qty    INTEGER NOT NULL DEFAULT 0,
  treat_qty   INTEGER NOT NULL DEFAULT 0 CHECK (treat_qty >= 0),
  choice      TEXT NOT NULL DEFAULT '',
  UNIQUE (order_id, product_id, choice)
);
INSERT INTO order_items_new (id, order_id, product_id, name, unit_price, qty, unit_cost, sent_qty, treat_qty)
  SELECT id, order_id, product_id, name, unit_price, qty, unit_cost, sent_qty, treat_qty FROM order_items;
DROP TABLE order_items;
ALTER TABLE order_items_new RENAME TO order_items;

CREATE TABLE order_item_choices (
  item_id        INTEGER NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  ingredient_id  INTEGER NOT NULL REFERENCES ingredients(id),
  qty            INTEGER NOT NULL CHECK (qty > 0),
  PRIMARY KEY (item_id, ingredient_id)
);

-- What one portion of an order line uses: its recipe + what the guest chose
CREATE VIEW item_uses AS
  SELECT oi.id AS item_id, oi.order_id, r.ingredient_id, r.qty
    FROM order_items oi JOIN recipe_items r ON r.product_id = oi.product_id
  UNION ALL
  SELECT oi.id, oi.order_id, c.ingredient_id, c.qty
    FROM order_items oi JOIN order_item_choices c ON c.item_id = oi.id;
