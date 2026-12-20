-- Kitchen timing: each dish has a prep time; a KOT's target is its slowest dish.
ALTER TABLE menu_item ADD COLUMN prep_minutes INT NOT NULL DEFAULT 15 CHECK (prep_minutes BETWEEN 1 AND 120);
ALTER TABLE kitchen_ticket ADD COLUMN target_minutes INT NOT NULL DEFAULT 15;

-- Who created the order: staff, the guest at the table (QR), or the restaurant's own online page.
ALTER TABLE orders ADD COLUMN source VARCHAR(10) NOT NULL DEFAULT 'STAFF' CHECK (source IN ('STAFF','TABLE_QR','ONLINE'));

-- Restaurant/outlet settings for guest-facing pages.
ALTER TABLE restaurant ADD COLUMN google_review_url VARCHAR(400);
ALTER TABLE outlet
    ADD COLUMN upi_id          VARCHAR(80),
    ADD COLUMN online_ordering BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN public_token    VARCHAR(40);
UPDATE outlet SET public_token = replace(gen_random_uuid()::text, '-', '');
ALTER TABLE outlet ALTER COLUMN public_token SET NOT NULL;
CREATE UNIQUE INDEX uq_outlet_public_token ON outlet(public_token);

-- Waiter sections: a table can belong to one waiter.
ALTER TABLE dining_table ADD COLUMN waiter_id UUID REFERENCES app_user(id) ON DELETE SET NULL;

-- Guest feedback after the bill (one per order).
CREATE TABLE feedback (
    id         UUID PRIMARY KEY,
    tenant_id  UUID NOT NULL REFERENCES tenant(id),
    outlet_id  UUID NOT NULL REFERENCES outlet(id),
    order_id   UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    rating     INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment    VARCHAR(600),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_feedback_outlet ON feedback(outlet_id, created_at DESC);

-- Customers, keyed by phone, built up from paid bills. Points: 1 per Rs 100.
CREATE TABLE customer (
    id           UUID PRIMARY KEY,
    tenant_id    UUID NOT NULL REFERENCES tenant(id),
    phone        VARCHAR(20) NOT NULL,
    name         VARCHAR(120),
    birthday     DATE,
    visits       INT NOT NULL DEFAULT 0,
    total_spent  NUMERIC(12,2) NOT NULL DEFAULT 0,
    points       INT NOT NULL DEFAULT 0,
    first_visit  TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_visit   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, phone)
);
CREATE TABLE customer_visit (
    order_id    UUID PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,  -- a bill counts once
    customer_id UUID NOT NULL REFERENCES customer(id) ON DELETE CASCADE
);

-- Bookings and the walk-in waitlist.
CREATE TABLE reservation (
    id          UUID PRIMARY KEY,
    tenant_id   UUID NOT NULL REFERENCES tenant(id),
    outlet_id   UUID NOT NULL REFERENCES outlet(id),
    kind        VARCHAR(10) NOT NULL CHECK (kind IN ('BOOKING','WAITLIST')),
    name        VARCHAR(120) NOT NULL,
    phone       VARCHAR(20),
    party_size  INT NOT NULL CHECK (party_size BETWEEN 1 AND 50),
    at          TIMESTAMPTZ,
    table_id    UUID REFERENCES dining_table(id) ON DELETE SET NULL,
    status      VARCHAR(10) NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING','NOTIFIED','SEATED','CANCELLED','NO_SHOW')),
    notes       VARCHAR(300),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_reservation_outlet ON reservation(outlet_id, status, at);

-- "Book a demo" requests from the public landing page.
CREATE TABLE demo_request (
    id          UUID PRIMARY KEY,
    name        VARCHAR(120) NOT NULL,
    restaurant  VARCHAR(160) NOT NULL,
    phone       VARCHAR(20) NOT NULL,
    city        VARCHAR(80),
    outlets     INT,
    message     VARCHAR(600),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Self-service sign-ups get a 14-day trial; existing restaurants (and the demo) have none.
ALTER TABLE tenant ADD COLUMN trial_ends_at TIMESTAMPTZ;

-- Portions-left board: optional per dish. Each KOT takes portions off; at zero the dish is sold out.
ALTER TABLE menu_item
    ADD COLUMN stock_left   INT CHECK (stock_left >= 0),
    ADD COLUMN low_stock_at INT NOT NULL DEFAULT 5 CHECK (low_stock_at >= 0);
