-- Monthly payments: the amount can change (a raise, a new rent). Each change is kept
-- with the month it starts from, so earlier months keep their old amount.
CREATE TABLE payroll_amounts (
  payroll_id  INTEGER NOT NULL REFERENCES payroll(id),
  from_month  TEXT NOT NULL,                         -- "2026-11"
  monthly     INTEGER NOT NULL CHECK (monthly >= 0),  -- qepik per month
  PRIMARY KEY (payroll_id, from_month)
);
-- what is on the list now counts for every earlier month too
INSERT INTO payroll_amounts (payroll_id, from_month, monthly) SELECT id, '2000-01', monthly FROM payroll;
