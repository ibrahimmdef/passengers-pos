-- 1) Monthly payments: the payroll list now also holds fixed monthly bills
--    (rent, utilities, internet …). kind = 'salary' or 'bill'.
--    Paying a bill = an expense with category 'bills' and payroll_id.
ALTER TABLE payroll ADD COLUMN kind TEXT NOT NULL DEFAULT 'salary' CHECK (kind IN ('salary', 'bill'));

-- 2) Your own expense types (besides Market, Repairs, Extra, Other).
--    An expense of such a type stores the type's name in expenses.category.
CREATE TABLE expense_types (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 3) Expenses: category is no longer a fixed list (own types + 'bills'); the app checks it.
CREATE TABLE expenses_new (
  id           INTEGER PRIMARY KEY,
  date         TEXT NOT NULL,
  amount       INTEGER NOT NULL CHECK (amount > 0),
  category     TEXT NOT NULL CHECK (category <> ''),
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
INSERT INTO expenses_new SELECT id, date, amount, category, note, paid_from, shift_id, supplier_id, person_id, payroll_id, created_by, created_at FROM expenses;
DROP TABLE expenses;
ALTER TABLE expenses_new RENAME TO expenses;
CREATE INDEX expenses_date ON expenses(date);
CREATE INDEX expenses_shift ON expenses(shift_id);
CREATE INDEX expenses_supplier ON expenses(supplier_id);
CREATE INDEX expenses_payroll ON expenses(payroll_id);
