-- RestaurantOS Phase 1: tenancy, auth, setup, menu, tables, orders, kitchen, billing, audit.
-- Every business row carries tenant_id; outlet-scoped rows also carry outlet_id.

CREATE TABLE tenant (
    id          UUID PRIMARY KEY,
    name        VARCHAR(160) NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE restaurant (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL UNIQUE REFERENCES tenant(id),
    name                VARCHAR(160) NOT NULL,
    restaurant_type     VARCHAR(40)  NOT NULL DEFAULT 'CASUAL_DINING',
    legal_name          VARCHAR(200),
    gstin               VARCHAR(15),
    fssai_no            VARCHAR(20),
    currency            VARCHAR(3)   NOT NULL DEFAULT 'INR',
    phone               VARCHAR(20),
    email               VARCHAR(160),
    onboarding_complete BOOLEAN      NOT NULL DEFAULT false,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE outlet (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenant(id),
    restaurant_id       UUID NOT NULL REFERENCES restaurant(id),
    name                VARCHAR(160) NOT NULL,
    address             VARCHAR(400),
    city                VARCHAR(80),
    state_code          VARCHAR(2),
    phone               VARCHAR(20),
    gstin               VARCHAR(15),
    opens_at            TIME,
    closes_at           TIME,
    service_charge_pct  NUMERIC(5,2) NOT NULL DEFAULT 0,
    round_off           BOOLEAN      NOT NULL DEFAULT true,
    invoice_prefix      VARCHAR(12)  NOT NULL DEFAULT 'INV',
    next_invoice_no     BIGINT       NOT NULL DEFAULT 1,
    next_order_no       BIGINT       NOT NULL DEFAULT 1,
    next_kot_no         BIGINT       NOT NULL DEFAULT 1,
    receipt_header      VARCHAR(400),
    receipt_footer      VARCHAR(400) DEFAULT 'Thank you! Visit again.',
    active              BOOLEAN      NOT NULL DEFAULT true,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_outlet_tenant ON outlet(tenant_id);

-- Tax rules are data, not code: a restaurant configures its own rates.
CREATE TABLE tax_configuration (
    id          UUID PRIMARY KEY,
    tenant_id   UUID NOT NULL REFERENCES tenant(id),
    name        VARCHAR(80)  NOT NULL,
    rate_pct    NUMERIC(5,2) NOT NULL CHECK (rate_pct >= 0 AND rate_pct <= 100),
    inclusive   BOOLEAN      NOT NULL DEFAULT false,  -- menu price already includes tax
    split_cgst_sgst BOOLEAN  NOT NULL DEFAULT true,   -- show as CGST + SGST halves (intra-state)
    is_default  BOOLEAN      NOT NULL DEFAULT false,
    active      BOOLEAN      NOT NULL DEFAULT true,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, name)
);

CREATE TABLE app_user (
    id                UUID PRIMARY KEY,
    tenant_id         UUID NOT NULL REFERENCES tenant(id),
    name              VARCHAR(120) NOT NULL,
    username          VARCHAR(120) NOT NULL UNIQUE,
    phone             VARCHAR(20),
    password_hash     VARCHAR(100) NOT NULL,
    role              VARCHAR(20)  NOT NULL CHECK (role IN ('OWNER','MANAGER','CASHIER','WAITER','KITCHEN')),
    extra_permissions VARCHAR(400) NOT NULL DEFAULT '',  -- comma-separated grants on top of the role defaults
    kitchen_station   VARCHAR(20),
    active            BOOLEAN      NOT NULL DEFAULT true,
    last_login_at     TIMESTAMPTZ,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_user_tenant ON app_user(tenant_id);

-- Outlets a non-owner may work in. Owners implicitly see every outlet of their tenant.
CREATE TABLE user_outlet (
    user_id   UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    outlet_id UUID NOT NULL REFERENCES outlet(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, outlet_id)
);

CREATE TABLE refresh_token (
    id          UUID PRIMARY KEY,
    user_id     UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    token_hash  VARCHAR(64) NOT NULL UNIQUE,
    expires_at  TIMESTAMPTZ NOT NULL,
    revoked     BOOLEAN     NOT NULL DEFAULT false,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_refresh_user ON refresh_token(user_id);

CREATE TABLE seating_area (
    id         UUID PRIMARY KEY,
    tenant_id  UUID NOT NULL REFERENCES tenant(id),
    outlet_id  UUID NOT NULL REFERENCES outlet(id),
    name       VARCHAR(80) NOT NULL,
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (outlet_id, name)
);

CREATE TABLE dining_table (
    id            UUID PRIMARY KEY,
    tenant_id     UUID NOT NULL REFERENCES tenant(id),
    outlet_id     UUID NOT NULL REFERENCES outlet(id),
    area_id       UUID REFERENCES seating_area(id) ON DELETE SET NULL,
    label         VARCHAR(20) NOT NULL,
    seats         INT NOT NULL DEFAULT 4 CHECK (seats > 0),
    active        BOOLEAN NOT NULL DEFAULT true,
    sort_order    INT NOT NULL DEFAULT 0,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (outlet_id, label)
);
CREATE INDEX idx_table_outlet ON dining_table(outlet_id);

CREATE TABLE menu_category (
    id         UUID PRIMARY KEY,
    tenant_id  UUID NOT NULL REFERENCES tenant(id),
    name       VARCHAR(80) NOT NULL,
    sort_order INT NOT NULL DEFAULT 0,
    active     BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, name)
);

CREATE TABLE menu_item (
    id               UUID PRIMARY KEY,
    tenant_id        UUID NOT NULL REFERENCES tenant(id),
    category_id      UUID NOT NULL REFERENCES menu_category(id),
    name             VARCHAR(120) NOT NULL,
    short_code       VARCHAR(10),
    description      VARCHAR(400),
    price            NUMERIC(10,2) NOT NULL CHECK (price >= 0),
    food_type        VARCHAR(10) NOT NULL DEFAULT 'VEG' CHECK (food_type IN ('VEG','NON_VEG','EGG')),
    station          VARCHAR(20) NOT NULL DEFAULT 'KITCHEN' CHECK (station IN ('KITCHEN','GRILL','BEVERAGE','DESSERT')),
    tax_config_id    UUID REFERENCES tax_configuration(id),
    image_path       VARCHAR(200),
    available        BOOLEAN NOT NULL DEFAULT true,
    active           BOOLEAN NOT NULL DEFAULT true,  -- false = archived (kept for order history)
    sort_order       INT NOT NULL DEFAULT 0,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_item_tenant_cat ON menu_item(tenant_id, category_id);

CREATE TABLE menu_variant (
    id         UUID PRIMARY KEY,
    item_id    UUID NOT NULL REFERENCES menu_item(id) ON DELETE CASCADE,
    name       VARCHAR(60) NOT NULL,
    price      NUMERIC(10,2) NOT NULL CHECK (price >= 0),
    sort_order INT NOT NULL DEFAULT 0,
    UNIQUE (item_id, name)
);

CREATE TABLE add_on (
    id         UUID PRIMARY KEY,
    item_id    UUID NOT NULL REFERENCES menu_item(id) ON DELETE CASCADE,
    name       VARCHAR(60) NOT NULL,
    price      NUMERIC(10,2) NOT NULL CHECK (price >= 0),
    sort_order INT NOT NULL DEFAULT 0,
    UNIQUE (item_id, name)
);

CREATE TABLE orders (
    id                 UUID PRIMARY KEY,
    tenant_id          UUID NOT NULL REFERENCES tenant(id),
    outlet_id          UUID NOT NULL REFERENCES outlet(id),
    order_no           BIGINT NOT NULL,
    order_type         VARCHAR(12) NOT NULL CHECK (order_type IN ('DINE_IN','TAKEAWAY','DELIVERY')),
    table_id           UUID REFERENCES dining_table(id),
    status             VARCHAR(12) NOT NULL CHECK (status IN ('CREATED','CONFIRMED','PREPARING','READY','COMPLETED','CANCELLED')),
    customer_name      VARCHAR(120),
    customer_phone     VARCHAR(20),
    delivery_address   VARCHAR(400),
    guests             INT,
    notes              VARCHAR(400),
    bill_requested     BOOLEAN NOT NULL DEFAULT false,
    discount_type      VARCHAR(8) CHECK (discount_type IN ('PERCENT','FLAT')),
    discount_value     NUMERIC(10,2) NOT NULL DEFAULT 0,
    discount_reason    VARCHAR(200),
    subtotal           NUMERIC(12,2) NOT NULL DEFAULT 0,
    discount_amount    NUMERIC(12,2) NOT NULL DEFAULT 0,
    service_charge     NUMERIC(12,2) NOT NULL DEFAULT 0,
    tax_total          NUMERIC(12,2) NOT NULL DEFAULT 0,
    round_off          NUMERIC(6,2)  NOT NULL DEFAULT 0,
    total              NUMERIC(12,2) NOT NULL DEFAULT 0,
    paid_total         NUMERIC(12,2) NOT NULL DEFAULT 0,
    refunded_total     NUMERIC(12,2) NOT NULL DEFAULT 0,
    payment_status     VARCHAR(10) NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID','PARTIAL','PAID','REFUNDED')),
    client_request_id  VARCHAR(64),
    created_by         UUID REFERENCES app_user(id),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at       TIMESTAMPTZ,
    version            BIGINT NOT NULL DEFAULT 0,
    UNIQUE (outlet_id, order_no),
    UNIQUE (tenant_id, client_request_id)  -- idempotency: a retried create returns the same order
);
CREATE INDEX idx_orders_outlet_status ON orders(outlet_id, status);
CREATE INDEX idx_orders_outlet_created ON orders(outlet_id, created_at DESC);
CREATE UNIQUE INDEX uq_orders_one_open_per_table ON orders(table_id) WHERE status NOT IN ('COMPLETED','CANCELLED');

CREATE TABLE order_item (
    id             UUID PRIMARY KEY,
    order_id       UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    menu_item_id   UUID NOT NULL REFERENCES menu_item(id),
    variant_id     UUID,                    -- snapshot reference, no FK: variants may be edited later
    item_name      VARCHAR(120) NOT NULL,   -- snapshot: menu edits never rewrite history
    variant_name   VARCHAR(60),
    addons_label   VARCHAR(300),
    unit_price     NUMERIC(10,2) NOT NULL,  -- base/variant price + add-ons
    quantity       INT NOT NULL CHECK (quantity > 0),
    tax_rate_pct   NUMERIC(5,2) NOT NULL DEFAULT 0,
    tax_inclusive  BOOLEAN NOT NULL DEFAULT false,
    tax_split      BOOLEAN NOT NULL DEFAULT true,
    station        VARCHAR(20) NOT NULL,
    notes          VARCHAR(200),
    sent_to_kitchen BOOLEAN NOT NULL DEFAULT false,
    cancelled      BOOLEAN NOT NULL DEFAULT false,
    cancel_reason  VARCHAR(200),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_order_item_order ON order_item(order_id);

CREATE TABLE order_status_history (
    id          UUID PRIMARY KEY,
    order_id    UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    from_status VARCHAR(12),
    to_status   VARCHAR(12) NOT NULL,
    changed_by  UUID REFERENCES app_user(id),
    note        VARCHAR(200),
    changed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_osh_order ON order_status_history(order_id);

CREATE TABLE kitchen_ticket (
    id          UUID PRIMARY KEY,
    tenant_id   UUID NOT NULL REFERENCES tenant(id),
    outlet_id   UUID NOT NULL REFERENCES outlet(id),
    order_id    UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    kot_no      BIGINT NOT NULL,
    station     VARCHAR(20) NOT NULL,
    status      VARCHAR(12) NOT NULL CHECK (status IN ('NEW','ACCEPTED','PREPARING','READY','SERVED','CANCELLED')),
    priority    BOOLEAN NOT NULL DEFAULT false,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    accepted_at TIMESTAMPTZ,
    started_at  TIMESTAMPTZ,
    ready_at    TIMESTAMPTZ,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_kt_outlet_status ON kitchen_ticket(outlet_id, status);
CREATE INDEX idx_kt_order ON kitchen_ticket(order_id);

CREATE TABLE kitchen_ticket_item (
    id            UUID PRIMARY KEY,
    ticket_id     UUID NOT NULL REFERENCES kitchen_ticket(id) ON DELETE CASCADE,
    order_item_id UUID NOT NULL REFERENCES order_item(id) ON DELETE CASCADE,
    name          VARCHAR(200) NOT NULL,
    quantity      INT NOT NULL,
    notes         VARCHAR(200),
    cancelled     BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX idx_kti_ticket ON kitchen_ticket_item(ticket_id);

CREATE TABLE invoice (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenant(id),
    outlet_id       UUID NOT NULL REFERENCES outlet(id),
    order_id        UUID NOT NULL UNIQUE REFERENCES orders(id),
    invoice_no      VARCHAR(30) NOT NULL,
    issued_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    subtotal        NUMERIC(12,2) NOT NULL,
    discount_amount NUMERIC(12,2) NOT NULL,
    service_charge  NUMERIC(12,2) NOT NULL,
    cgst            NUMERIC(12,2) NOT NULL,
    sgst            NUMERIC(12,2) NOT NULL,
    other_tax       NUMERIC(12,2) NOT NULL,
    tax_total       NUMERIC(12,2) NOT NULL,
    round_off       NUMERIC(6,2)  NOT NULL,
    total           NUMERIC(12,2) NOT NULL,
    gstin           VARCHAR(15),
    print_count     INT NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (outlet_id, invoice_no)
);

CREATE TABLE payment (
    id                UUID PRIMARY KEY,
    tenant_id         UUID NOT NULL REFERENCES tenant(id),
    outlet_id         UUID NOT NULL REFERENCES outlet(id),
    order_id          UUID NOT NULL REFERENCES orders(id),
    method            VARCHAR(10) NOT NULL CHECK (method IN ('CASH','CARD','UPI')),
    amount            NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    tendered          NUMERIC(12,2),
    change_given      NUMERIC(12,2),
    reference         VARCHAR(80),
    -- RECORDED = cashier confirmed receipt. We never mark a card/UPI payment as gateway-verified.
    status            VARCHAR(12) NOT NULL DEFAULT 'RECORDED',
    client_request_id VARCHAR(64),
    recorded_by       UUID REFERENCES app_user(id),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, client_request_id)
);
CREATE INDEX idx_payment_order ON payment(order_id);
CREATE INDEX idx_payment_outlet_created ON payment(outlet_id, created_at);

CREATE TABLE refund (
    id          UUID PRIMARY KEY,
    tenant_id   UUID NOT NULL REFERENCES tenant(id),
    outlet_id   UUID NOT NULL REFERENCES outlet(id),
    order_id    UUID NOT NULL REFERENCES orders(id),
    method      VARCHAR(10) NOT NULL CHECK (method IN ('CASH','CARD','UPI')),
    amount      NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    reason      VARCHAR(200) NOT NULL,
    refunded_by UUID REFERENCES app_user(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_refund_order ON refund(order_id);

CREATE TABLE audit_log (
    id         UUID PRIMARY KEY,
    tenant_id  UUID NOT NULL REFERENCES tenant(id),
    outlet_id  UUID,
    user_id    UUID,
    user_name  VARCHAR(120),
    action     VARCHAR(60) NOT NULL,
    entity     VARCHAR(40) NOT NULL,
    entity_id  UUID,
    details    VARCHAR(1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_tenant_created ON audit_log(tenant_id, created_at DESC);
