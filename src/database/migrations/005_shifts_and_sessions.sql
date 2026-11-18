-- Cashier login sessions and shifts.

-- A logged-in device. The id is a random token kept in an HttpOnly cookie.
CREATE TABLE sessions (
  id         TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  last_seen  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- A shift on the register: opened with a cash float, closed with a cash count.
CREATE TABLE shifts (
  id             INTEGER PRIMARY KEY,
  opened_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  opened_by      INTEGER NOT NULL REFERENCES users(id),
  opening_cash   INTEGER NOT NULL DEFAULT 0,   -- qepik in the drawer at the start
  closed_at      TEXT,
  closed_by      INTEGER REFERENCES users(id),
  expected_cash  INTEGER,                      -- opening cash + cash sales, at closing
  counted_cash   INTEGER,                      -- what the cashier counted
  note           TEXT
);
-- only one open shift at a time (every open shift has the same index value: 1)
CREATE UNIQUE INDEX shifts_one_open ON shifts((closed_at IS NULL)) WHERE closed_at IS NULL;

-- Which shift an order belongs to, and who closed it (paid / staff / cancelled).
-- orders.user_id (existing) = who opened it.
ALTER TABLE orders ADD COLUMN shift_id INTEGER REFERENCES shifts(id);
ALTER TABLE orders ADD COLUMN closed_by INTEGER REFERENCES users(id);
CREATE INDEX orders_shift ON orders(shift_id);
