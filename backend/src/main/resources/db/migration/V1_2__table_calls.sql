-- Guests tap "call waiter" on their table's page (QR on the table); the waiter taps the table on arrival.
ALTER TABLE dining_table ADD COLUMN public_token VARCHAR(40);
UPDATE dining_table SET public_token = replace(gen_random_uuid()::text, '-', '');
ALTER TABLE dining_table ALTER COLUMN public_token SET NOT NULL;
CREATE UNIQUE INDEX uq_table_public_token ON dining_table(public_token);

CREATE TABLE table_call (
    id                UUID PRIMARY KEY,
    tenant_id         UUID NOT NULL REFERENCES tenant(id),
    outlet_id         UUID NOT NULL REFERENCES outlet(id),
    table_id          UUID NOT NULL REFERENCES dining_table(id) ON DELETE CASCADE,
    reason            VARCHAR(10) NOT NULL CHECK (reason IN ('ORDER','HELP','BILL')),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    arrived_at        TIMESTAMPTZ,
    arrived_by        UUID REFERENCES app_user(id),
    response_seconds  INT
);
CREATE INDEX idx_table_call_outlet_created ON table_call(outlet_id, created_at DESC);
-- At most one waiting call per table; a second tap returns the same call.
CREATE UNIQUE INDEX uq_table_call_open ON table_call(table_id) WHERE arrived_at IS NULL;
