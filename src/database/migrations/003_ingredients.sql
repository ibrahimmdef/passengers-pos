-- Ingredients (coffee beans, milk, cups ...) and the recipes that use them.
-- Quantities are whole numbers in the ingredient's base unit: g, ml or pcs.

CREATE TABLE ingredients (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  unit       TEXT NOT NULL CHECK (unit IN ('g', 'ml', 'pcs')),
  stock_qty  INTEGER NOT NULL DEFAULT 0,   -- may go below 0: a sale is never blocked, a count fixes it
  low_level  INTEGER NOT NULL DEFAULT 0,   -- at or below this, show "Low"
  active     INTEGER NOT NULL DEFAULT 1
);

-- One line per ingredient in a product: Latte → 18 g beans, 220 ml milk, 1 cup
CREATE TABLE recipe_items (
  product_id     INTEGER NOT NULL REFERENCES products(id),
  ingredient_id  INTEGER NOT NULL REFERENCES ingredients(id),
  qty            INTEGER NOT NULL CHECK (qty > 0),
  PRIMARY KEY (product_id, ingredient_id)
);

-- Every change to ingredient stock, same idea as stock_moves
CREATE TABLE ingredient_moves (
  id             INTEGER PRIMARY KEY,
  ingredient_id  INTEGER NOT NULL REFERENCES ingredients(id),
  qty_delta      INTEGER NOT NULL,
  reason         TEXT NOT NULL CHECK (reason IN ('sale', 'staff', 'purchase', 'waste', 'adjust')),
  order_id       INTEGER REFERENCES orders(id),
  note           TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE INDEX ingredient_moves_ingredient ON ingredient_moves(ingredient_id, created_at);
CREATE INDEX ingredient_moves_order ON ingredient_moves(order_id);
