-- A category can be hidden (ERP → Products → Remove) when it has history.
-- Hidden categories are not shown on the POS.
ALTER TABLE categories ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
