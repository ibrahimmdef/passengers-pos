-- 1) Fixed ₼ discount: remember the amount the cashier typed. `discount` is what is
--    taken off now (never more than the order); when items are removed and added
--    again the discount goes back up to this amount.
ALTER TABLE orders ADD COLUMN discount_fixed INTEGER NOT NULL DEFAULT 0;
UPDATE orders SET discount_fixed = discount WHERE discount_percent = 0 AND discount > 0;

-- 2) Refund of a paid order (ERP → Sales → order). The guest got the money back:
--    the order stays 'paid' but every item becomes a treat (free), so the sale is 0 and
--    the cost of what was made is a loss. These columns remember what was given back.
ALTER TABLE orders ADD COLUMN refunded_at TEXT;
ALTER TABLE orders ADD COLUMN refunded_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN refunded_cash INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN refund_note TEXT;
ALTER TABLE orders ADD COLUMN refunded_by INTEGER REFERENCES users(id);
