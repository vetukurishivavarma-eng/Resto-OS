-- Per-outlet service targets (minutes) for the live floor map. Past these a table shows as kept waiting.
ALTER TABLE outlet
    ADD COLUMN wait_call_min  INT NOT NULL DEFAULT 2  CHECK (wait_call_min  BETWEEN 1 AND 120),
    ADD COLUMN wait_order_min INT NOT NULL DEFAULT 2  CHECK (wait_order_min BETWEEN 1 AND 120),
    ADD COLUMN wait_food_min  INT NOT NULL DEFAULT 20 CHECK (wait_food_min  BETWEEN 1 AND 120),
    ADD COLUMN wait_serve_min INT NOT NULL DEFAULT 2  CHECK (wait_serve_min BETWEEN 1 AND 120),
    ADD COLUMN wait_bill_min  INT NOT NULL DEFAULT 5  CHECK (wait_bill_min  BETWEEN 1 AND 120);
