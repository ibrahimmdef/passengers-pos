-- 1) What each supplier brings us: their ingredients and counted items.
--    The delivery form shows only these, so "Milk farm" only offers milk.
CREATE TABLE supplier_items (
  supplier_id    INTEGER NOT NULL REFERENCES suppliers(id),
  ingredient_id  INTEGER REFERENCES ingredients(id),
  product_id     INTEGER REFERENCES products(id),     -- counted items (track_stock), e.g. Coca-Cola
  CHECK ((ingredient_id IS NULL) != (product_id IS NULL))
);
CREATE UNIQUE INDEX supplier_items_ingredient ON supplier_items(supplier_id, ingredient_id) WHERE ingredient_id IS NOT NULL;
CREATE UNIQUE INDEX supplier_items_product ON supplier_items(supplier_id, product_id) WHERE product_id IS NOT NULL;

-- 2) Stock that came in with a delivery remembers it
ALTER TABLE ingredient_moves ADD COLUMN bill_id INTEGER REFERENCES supplier_bills(id);
ALTER TABLE stock_moves ADD COLUMN bill_id INTEGER REFERENCES supplier_bills(id);

-- 3) Expenses: paid in cash or by bank (POS cash outs stay "drawer").
--    The old "other" becomes "bank".
CREATE TABLE expenses_new (
  id           INTEGER PRIMARY KEY,
  date         TEXT NOT NULL,
  amount       INTEGER NOT NULL CHECK (amount > 0),
  category     TEXT NOT NULL CHECK (category IN ('rent', 'utilities', 'salaries', 'suppliers', 'supplies', 'repairs', 'other')),
  note         TEXT NOT NULL DEFAULT '',
  -- drawer = POS "Cash out" during a shift (lowers the expected cash)
  -- cash   = paid in cash (ERP)      bank = bank transfer or card (ERP)
  paid_from    TEXT NOT NULL CHECK (paid_from IN ('drawer', 'cash', 'bank')),
  shift_id     INTEGER REFERENCES shifts(id),
  supplier_id  INTEGER REFERENCES suppliers(id),
  person_id    INTEGER REFERENCES users(id),
  created_by   INTEGER REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  CHECK ((paid_from = 'drawer') = (shift_id IS NOT NULL))
);
INSERT INTO expenses_new
  SELECT id, date, amount, category, note,
    CASE WHEN paid_from = 'drawer' AND shift_id IS NOT NULL THEN 'drawer' WHEN paid_from = 'drawer' THEN 'cash' ELSE 'bank' END,
    shift_id, supplier_id, person_id, created_by, created_at
  FROM expenses;
DROP TABLE expenses;
ALTER TABLE expenses_new RENAME TO expenses;
CREATE INDEX expenses_date ON expenses(date);
CREATE INDEX expenses_shift ON expenses(shift_id);
CREATE INDEX expenses_supplier ON expenses(supplier_id);
