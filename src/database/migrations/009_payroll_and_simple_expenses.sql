-- 1) Payroll: people who get a monthly salary (they don't need a POS login).
--    Salary payments are expenses with category 'salaries' and payroll_id.
CREATE TABLE payroll (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  monthly     INTEGER NOT NULL DEFAULT 0 CHECK (monthly >= 0),   -- qepik per month
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 2) Expenses: new category 'extra', and a link to the payroll person.
--    Old 'rent' / 'utilities' rows are kept as they are (no longer offered).
CREATE TABLE expenses_new (
  id           INTEGER PRIMARY KEY,
  date         TEXT NOT NULL,
  amount       INTEGER NOT NULL CHECK (amount > 0),
  category     TEXT NOT NULL CHECK (category IN ('rent', 'utilities', 'salaries', 'suppliers', 'supplies', 'repairs', 'extra', 'other')),
  note         TEXT NOT NULL DEFAULT '',
  paid_from    TEXT NOT NULL CHECK (paid_from IN ('drawer', 'cash', 'bank')),
  shift_id     INTEGER REFERENCES shifts(id),
  supplier_id  INTEGER REFERENCES suppliers(id),
  person_id    INTEGER REFERENCES users(id),
  payroll_id   INTEGER REFERENCES payroll(id),
  created_by   INTEGER REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  CHECK ((paid_from = 'drawer') = (shift_id IS NOT NULL))
);
INSERT INTO expenses_new (id, date, amount, category, note, paid_from, shift_id, supplier_id, person_id, created_by, created_at)
  SELECT id, date, amount, category, note, paid_from, shift_id, supplier_id, person_id, created_by, created_at FROM expenses;
DROP TABLE expenses;
ALTER TABLE expenses_new RENAME TO expenses;
CREATE INDEX expenses_date ON expenses(date);
CREATE INDEX expenses_shift ON expenses(shift_id);
CREATE INDEX expenses_supplier ON expenses(supplier_id);
CREATE INDEX expenses_payroll ON expenses(payroll_id);
