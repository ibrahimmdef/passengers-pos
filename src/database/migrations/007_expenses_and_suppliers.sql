-- Expenses (money that left the café) and suppliers (who we buy from, what we owe them).

-- People and companies we buy goods from
CREATE TABLE suppliers (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone       TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- Every payment that leaves the café: rent, bills, salaries, supplier payments,
-- milk bought with drawer cash ("cash out" on the POS) …
CREATE TABLE expenses (
  id           INTEGER PRIMARY KEY,
  date         TEXT NOT NULL,                     -- business date, YYYY-MM-DD
  amount       INTEGER NOT NULL CHECK (amount > 0),  -- qepik
  category     TEXT NOT NULL CHECK (category IN ('rent', 'utilities', 'salaries', 'suppliers', 'supplies', 'repairs', 'other')),
  note         TEXT NOT NULL DEFAULT '',
  -- drawer = taken from the POS cash drawer during a shift (lowers the expected cash)
  -- other  = bank, card, the owner's pocket … (does not touch the drawer)
  paid_from    TEXT NOT NULL CHECK (paid_from IN ('drawer', 'other')),
  shift_id     INTEGER REFERENCES shifts(id),     -- set when paid from the drawer
  supplier_id  INTEGER REFERENCES suppliers(id),  -- a payment to a supplier
  person_id    INTEGER REFERENCES users(id),      -- whose salary
  created_by   INTEGER REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  CHECK (paid_from = 'other' OR shift_id IS NOT NULL)
);
CREATE INDEX expenses_date ON expenses(date);
CREATE INDEX expenses_shift ON expenses(shift_id);
CREATE INDEX expenses_supplier ON expenses(supplier_id);

-- Goods taken from a supplier without paying yet (what we owe them).
-- Paying them later is an expense with supplier_id.
CREATE TABLE supplier_bills (
  id           INTEGER PRIMARY KEY,
  supplier_id  INTEGER NOT NULL REFERENCES suppliers(id),
  date         TEXT NOT NULL,
  amount       INTEGER NOT NULL CHECK (amount > 0),
  note         TEXT NOT NULL DEFAULT '',
  created_by   INTEGER REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE INDEX supplier_bills_supplier ON supplier_bills(supplier_id);
