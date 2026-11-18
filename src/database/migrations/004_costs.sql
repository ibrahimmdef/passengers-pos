-- Purchase costs, so the ERP can show cost per drink and gross profit.
-- All money in qepik. Ingredient cost is per 1000 base units (per kg, per L, per 1000 pcs)
-- so small amounts like 18 g stay precise without fractions.

-- Average purchase cost of an ingredient, qepik per 1000 g / ml / pcs
ALTER TABLE ingredients ADD COLUMN cost_per_1000 INTEGER NOT NULL DEFAULT 0;

-- Average purchase cost of one counted item (e.g. one brownie), qepik
ALTER TABLE products ADD COLUMN unit_cost INTEGER NOT NULL DEFAULT 0;

-- Cost of one unit of this line, frozen when the order is closed (paid / staff).
-- NULL = order still open, or closed before costs existed.
ALTER TABLE order_items ADD COLUMN unit_cost INTEGER;

-- Total amount paid for a "Received" move (optional), qepik
ALTER TABLE ingredient_moves ADD COLUMN cost INTEGER;
ALTER TABLE stock_moves ADD COLUMN cost INTEGER;
