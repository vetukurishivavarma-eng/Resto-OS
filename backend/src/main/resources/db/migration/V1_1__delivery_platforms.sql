-- Swiggy / Zomato orders entered at the counter. V1_1 so it sorts before phase2's V2.
ALTER TABLE orders
    ADD COLUMN channel            VARCHAR(10) NOT NULL DEFAULT 'DIRECT' CHECK (channel IN ('DIRECT','SWIGGY','ZOMATO')),
    ADD COLUMN platform_order_ref VARCHAR(40),
    ADD COLUMN commission_pct     NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (commission_pct BETWEEN 0 AND 60);
-- The same Swiggy/Zomato order can't be punched in twice.
CREATE UNIQUE INDEX uq_orders_platform_ref ON orders(outlet_id, channel, platform_order_ref) WHERE platform_order_ref IS NOT NULL;

ALTER TABLE outlet
    ADD COLUMN swiggy_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (swiggy_commission_pct BETWEEN 0 AND 60),
    ADD COLUMN zomato_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (zomato_commission_pct BETWEEN 0 AND 60);

-- "Paid on the app": the platform collected the money and settles it later.
ALTER TABLE payment DROP CONSTRAINT payment_method_check;
ALTER TABLE payment ADD CONSTRAINT payment_method_check CHECK (method IN ('CASH','CARD','UPI','PLATFORM'));
ALTER TABLE refund DROP CONSTRAINT refund_method_check;
ALTER TABLE refund ADD CONSTRAINT refund_method_check CHECK (method IN ('CASH','CARD','UPI','PLATFORM'));
