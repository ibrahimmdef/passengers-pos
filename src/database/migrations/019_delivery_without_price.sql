-- A delivery may come without a price (free, or the price isn't known yet): the goods
-- still go into stock and we owe nothing. SQLite can't change a CHECK (amount > 0 → >= 0),
-- so the table is copied. The stock moves point at it: their links are kept aside meanwhile.
CREATE TABLE bill_links AS
  SELECT 'i' AS kind, id, bill_id FROM ingredient_moves WHERE bill_id IS NOT NULL
  UNION ALL
  SELECT 's', id, bill_id FROM stock_moves WHERE bill_id IS NOT NULL;
UPDATE ingredient_moves SET bill_id = NULL WHERE bill_id IS NOT NULL;
UPDATE stock_moves SET bill_id = NULL WHERE bill_id IS NOT NULL;

CREATE TABLE supplier_bills_new (
  id           INTEGER PRIMARY KEY,
  supplier_id  INTEGER NOT NULL REFERENCES suppliers(id),
  date         TEXT NOT NULL,
  amount       INTEGER NOT NULL CHECK (amount >= 0),
  note         TEXT NOT NULL DEFAULT '',
  created_by   INTEGER REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
INSERT INTO supplier_bills_new SELECT id, supplier_id, date, amount, note, created_by, created_at FROM supplier_bills;
DROP TABLE supplier_bills;
ALTER TABLE supplier_bills_new RENAME TO supplier_bills;
CREATE INDEX supplier_bills_supplier ON supplier_bills(supplier_id);

UPDATE ingredient_moves SET bill_id = (SELECT bill_id FROM bill_links WHERE kind = 'i' AND id = ingredient_moves.id)
  WHERE id IN (SELECT id FROM bill_links WHERE kind = 'i');
UPDATE stock_moves SET bill_id = (SELECT bill_id FROM bill_links WHERE kind = 's' AND id = stock_moves.id)
  WHERE id IN (SELECT id FROM bill_links WHERE kind = 's');
DROP TABLE bill_links;
