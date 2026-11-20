-- Table areas: where a table stands — Floor, Terrace, Upstairs …
-- The POS shows each area under its own heading. Area is only for dine-in tables
-- (kind = 'dine_in'); Takeaway and Staff have none.
CREATE TABLE table_areas (
  id      INTEGER PRIMARY KEY,
  name    TEXT NOT NULL UNIQUE,
  sort    INTEGER NOT NULL DEFAULT 0
);
INSERT INTO table_areas (name, sort) VALUES ('Floor', 1);

ALTER TABLE tables ADD COLUMN area_id INTEGER REFERENCES table_areas(id);
UPDATE tables SET area_id = (SELECT id FROM table_areas WHERE name = 'Floor') WHERE kind = 'dine_in';
