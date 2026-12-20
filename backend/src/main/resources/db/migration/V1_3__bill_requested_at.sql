-- When the bill was asked for, so the floor map can show how long the table has waited for it.
ALTER TABLE orders ADD COLUMN bill_requested_at TIMESTAMPTZ;
UPDATE orders SET bill_requested_at = updated_at WHERE bill_requested;
