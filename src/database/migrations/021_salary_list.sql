-- Who is offered under POS → Cash out → Salary (ERP → Users → "Gets a salary").
-- 1 = shown, 0 = hidden, empty = by role: cashiers shown, admins (owner, technician …) hidden.
ALTER TABLE users ADD COLUMN gets_salary INTEGER CHECK (gets_salary IN (0, 1));
