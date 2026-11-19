-- Treats ("ikram"): something given to a guest for free.
-- treat_qty = how many of this line are on the house (0 … qty).
-- They are not a sale (no money), but they leave stock; their cost is a loss
-- shown as "Treats" (like staff use).
ALTER TABLE order_items ADD COLUMN treat_qty INTEGER NOT NULL DEFAULT 0 CHECK (treat_qty >= 0);
