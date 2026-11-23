-- A new kind of print: "bill" — the guest's bill before payment (items, discount,
-- treats, total; no payment). SQLite can't change a CHECK, so the queue table is
-- copied into a new one that allows it.
CREATE TABLE print_jobs_new (
  id          INTEGER PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('bar', 'receipt', 'bill', 'x_report', 'z_report', 'test')),
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'printed', 'failed')),
  error       TEXT,
  attempts    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  printed_at  TEXT
);
INSERT INTO print_jobs_new SELECT id, kind, title, body, status, error, attempts, created_at, printed_at FROM print_jobs;
DROP TABLE print_jobs;
ALTER TABLE print_jobs_new RENAME TO print_jobs;
CREATE INDEX print_jobs_status ON print_jobs(status, id);
