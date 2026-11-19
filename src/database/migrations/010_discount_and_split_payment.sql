-- Discount and "cash + card" payments.
--   discount (qepik) already exists; discount_percent remembers the % chosen (for the receipt).
--   cash_amount / card_amount: how much of the total was paid in cash and by card.
--   A split payment keeps payment_method = 'card' (the column only allows cash / card);
--   always use cash_amount / card_amount for money totals.
ALTER TABLE orders ADD COLUMN discount_percent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN cash_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN card_amount INTEGER NOT NULL DEFAULT 0;
UPDATE orders SET cash_amount = total WHERE status = 'paid' AND payment_method = 'cash';
UPDATE orders SET card_amount = total WHERE status = 'paid' AND payment_method = 'card';
