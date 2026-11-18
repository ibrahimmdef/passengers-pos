-- Printing (bar tickets, receipts, X/Z reports) and app settings.

-- Simple key/value settings edited in ERP → Settings
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Everything to print goes through this queue, so a sale never waits for
-- (or fails because of) the printer. A background worker sends pending jobs.
CREATE TABLE print_jobs (
  id          INTEGER PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('bar', 'receipt', 'x_report', 'z_report', 'test')),
  title       TEXT NOT NULL,                 -- "Bar · Table 3 · #047"
  body        TEXT NOT NULL,                 -- JSON list of lines (see logic/tickets.ts)
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'printed', 'failed')),
  error       TEXT,
  attempts    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  printed_at  TEXT
);
CREATE INDEX print_jobs_status ON print_jobs(status, id);

-- How many of this line were already sent to the bar
ALTER TABLE order_items ADD COLUMN sent_qty INTEGER NOT NULL DEFAULT 0;
