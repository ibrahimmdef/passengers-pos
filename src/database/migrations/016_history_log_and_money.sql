-- 1) Stock = the sum of its moves, always. Items whose starting stock was written
--    without a move get one "Starting stock" move (before their first move), so the
--    stock on any past day can be worked out from the moves.
INSERT INTO stock_moves (product_id, qty_delta, reason, note, cost, created_at)
SELECT p.id,
  p.stock_qty - (SELECT coalesce(sum(qty_delta), 0) FROM stock_moves WHERE product_id = p.id),
  'adjust', 'Starting stock', 0,
  coalesce((SELECT datetime(min(created_at), '-1 minute') FROM stock_moves WHERE product_id = p.id), datetime('now', 'localtime'))
FROM products p
WHERE p.track_stock = 1
  AND p.stock_qty <> (SELECT coalesce(sum(qty_delta), 0) FROM stock_moves WHERE product_id = p.id);

INSERT INTO ingredient_moves (ingredient_id, qty_delta, reason, note, cost, created_at)
SELECT i.id,
  i.stock_qty - (SELECT coalesce(sum(qty_delta), 0) FROM ingredient_moves WHERE ingredient_id = i.id),
  'adjust', 'Starting stock', 0,
  coalesce((SELECT datetime(min(created_at), '-1 minute') FROM ingredient_moves WHERE ingredient_id = i.id), datetime('now', 'localtime'))
FROM ingredients i
WHERE i.stock_qty <> (SELECT coalesce(sum(qty_delta), 0) FROM ingredient_moves WHERE ingredient_id = i.id);

-- 2) Cost history: every change of an ingredient's or a counted item's cost is kept,
--    so the value of the stock on a past day uses the cost of that day.
--    Filled by triggers — whatever changes the cost, it is recorded.
CREATE TABLE cost_history (
  id          INTEGER PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('ingredient', 'product')),
  item_id     INTEGER NOT NULL,
  cost        INTEGER NOT NULL,          -- ingredient: qepik per 1000 units; product: qepik per piece
  changed_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE INDEX cost_history_item ON cost_history(kind, item_id, changed_at);

-- what we know today counts from the first move of each item
INSERT INTO cost_history (kind, item_id, cost, changed_at)
SELECT 'ingredient', i.id, i.cost_per_1000,
  coalesce((SELECT min(created_at) FROM ingredient_moves WHERE ingredient_id = i.id), datetime('now', 'localtime'))
FROM ingredients i;
INSERT INTO cost_history (kind, item_id, cost, changed_at)
SELECT 'product', p.id, p.unit_cost,
  coalesce((SELECT min(created_at) FROM stock_moves WHERE product_id = p.id), datetime('now', 'localtime'))
FROM products p WHERE p.track_stock = 1;

CREATE TRIGGER ingredient_cost_new AFTER INSERT ON ingredients
BEGIN
  INSERT INTO cost_history (kind, item_id, cost) VALUES ('ingredient', NEW.id, NEW.cost_per_1000);
END;
CREATE TRIGGER ingredient_cost_changed AFTER UPDATE OF cost_per_1000 ON ingredients
WHEN NEW.cost_per_1000 <> OLD.cost_per_1000
BEGIN
  INSERT INTO cost_history (kind, item_id, cost) VALUES ('ingredient', NEW.id, NEW.cost_per_1000);
END;
CREATE TRIGGER product_cost_new AFTER INSERT ON products WHEN NEW.track_stock = 1
BEGIN
  INSERT INTO cost_history (kind, item_id, cost) VALUES ('product', NEW.id, NEW.unit_cost);
END;
CREATE TRIGGER product_cost_changed AFTER UPDATE OF unit_cost, track_stock ON products
WHEN NEW.track_stock = 1 AND (NEW.unit_cost <> OLD.unit_cost OR OLD.track_stock = 0)
BEGIN
  INSERT INTO cost_history (kind, item_id, cost) VALUES ('product', NEW.id, NEW.unit_cost);
END;

-- 3) Change log: who changed what in the ERP (and a few POS actions).
CREATE TABLE change_log (
  id          INTEGER PRIMARY KEY,
  at          TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  user_id     INTEGER REFERENCES users(id),
  area        TEXT NOT NULL,             -- Products, Expenses, POS …
  action      TEXT NOT NULL,             -- "Product saved", "Order cancelled" …
  detail      TEXT NOT NULL DEFAULT ''   -- what was sent / before → after
);
CREATE INDEX change_log_at ON change_log(at);

-- 4) Cash and bank: money moves that are not sales or expenses.
--    count    = we counted the real balance; the row is the difference (actual − computed)
--    transfer = cash → bank or bank → cash (two rows: − and +)
--    owner    = the owner took money out (−) or put money in (+); not an expense
--    refund   = money given back for an order of a closed shift (ERP → order → Refund)
CREATE TABLE money_moves (
  id          INTEGER PRIMARY KEY,
  date        TEXT NOT NULL,
  account     TEXT NOT NULL CHECK (account IN ('cash', 'bank')),
  amount      INTEGER NOT NULL,          -- qepik, + in / − out
  kind        TEXT NOT NULL CHECK (kind IN ('count', 'transfer', 'owner', 'refund')),
  note        TEXT NOT NULL DEFAULT '',
  pair_id     INTEGER,                   -- the other row of a transfer
  order_id    INTEGER REFERENCES orders(id),   -- refund
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE INDEX money_moves_date ON money_moves(date);
