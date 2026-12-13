-- Phase 2: recipes, inventory, stock movements, suppliers, purchasing, wastage.
-- Ingredients and recipes are shared by the restaurant (tenant); stock is held per outlet.
-- Every change to stock is a row in stock_movement; stock.quantity is the running balance.

alter table outlet add column next_po_no bigint not null default 1,
                   add column next_grn_no bigint not null default 1;

create table ingredient (
    id            uuid primary key,
    tenant_id     uuid not null references tenant(id),
    name          varchar(120) not null,
    unit          varchar(4) not null check (unit in ('KG','G','L','ML','PC')),
    category      varchar(60),
    cost_per_unit numeric(12,4) not null default 0 check (cost_per_unit >= 0), -- latest purchase price per unit
    active        boolean not null default true,
    created_at    timestamptz not null default now(),
    updated_at    timestamptz not null default now()
);
create unique index uq_ingredient_name on ingredient(tenant_id, lower(name)) where active;

create table stock (
    id            uuid primary key,
    tenant_id     uuid not null references tenant(id),
    outlet_id     uuid not null references outlet(id),
    ingredient_id uuid not null references ingredient(id),
    quantity      numeric(14,4) not null default 0,   -- may go negative if sales are recorded before a delivery is entered
    min_quantity  numeric(14,4) not null default 0 check (min_quantity >= 0),
    updated_at    timestamptz not null default now(),
    unique (outlet_id, ingredient_id)
);

create table stock_movement (
    id            uuid primary key,
    tenant_id     uuid not null references tenant(id),
    outlet_id     uuid not null references outlet(id),
    ingredient_id uuid not null references ingredient(id),
    type          varchar(20) not null check (type in ('OPENING','PURCHASE','CONSUMPTION','WASTAGE','ADJUSTMENT','COUNT','TRANSFER_IN','TRANSFER_OUT')),
    quantity      numeric(14,4) not null,             -- signed: + in, - out
    unit_cost     numeric(12,4) not null default 0,   -- cost per unit at the time of the movement
    balance_after numeric(14,4) not null,
    reason        varchar(200),
    source_type   varchar(20),                        -- ORDER, GRN, WASTAGE, COUNT, TRANSFER
    source_id     uuid,
    user_id       uuid references app_user(id),
    created_at    timestamptz not null default now()
);
create index ix_movement_ingredient on stock_movement(outlet_id, ingredient_id, created_at desc);
create index ix_movement_type on stock_movement(outlet_id, type, created_at);
-- An order's ingredients are deducted once, no matter how often completion is retried or re-synced.
create unique index uq_consumption_once on stock_movement(source_id, ingredient_id) where type = 'CONSUMPTION';

create table recipe (
    id           uuid primary key,
    tenant_id    uuid not null references tenant(id),
    menu_item_id uuid not null references menu_item(id),
    variant_id   uuid references menu_variant(id) on delete cascade, -- null = applies to the dish (and to sizes without their own recipe)
    notes        varchar(400),
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now()
);
create unique index uq_recipe_item on recipe(menu_item_id) where variant_id is null;
create unique index uq_recipe_variant on recipe(menu_item_id, variant_id) where variant_id is not null;

create table recipe_ingredient (
    id            uuid primary key,
    recipe_id     uuid not null references recipe(id) on delete cascade,
    ingredient_id uuid not null references ingredient(id),
    quantity      numeric(12,4) not null check (quantity > 0), -- in the ingredient's unit, per one portion
    unique (recipe_id, ingredient_id)
);

create table wastage_record (
    id            uuid primary key,
    tenant_id     uuid not null references tenant(id),
    outlet_id     uuid not null references outlet(id),
    ingredient_id uuid references ingredient(id),
    menu_item_id  uuid references menu_item(id),
    variant_id    uuid references menu_variant(id) on delete set null,
    quantity      numeric(12,4) not null check (quantity > 0),
    reason        varchar(20) not null check (reason in ('SPOILED','EXPIRED','OVERCOOKED','DROPPED','RETURNED','OTHER')),
    note          varchar(200),
    cost          numeric(12,2) not null default 0,
    user_id       uuid references app_user(id),
    created_at    timestamptz not null default now(),
    check ((ingredient_id is null) <> (menu_item_id is null))
);
create index ix_wastage_outlet on wastage_record(outlet_id, created_at desc);

create table stock_count (
    id             uuid primary key,
    tenant_id      uuid not null references tenant(id),
    outlet_id      uuid not null references outlet(id),
    note           varchar(200),
    variance_value numeric(12,2) not null default 0,
    user_id        uuid references app_user(id),
    created_at     timestamptz not null default now()
);
create table stock_count_line (
    id            uuid primary key,
    count_id      uuid not null references stock_count(id) on delete cascade,
    ingredient_id uuid not null references ingredient(id),
    expected      numeric(14,4) not null,   -- what the system expected (theoretical)
    counted       numeric(14,4) not null,   -- what was physically counted
    unit_cost     numeric(12,4) not null
);

create table supplier (
    id                 uuid primary key,
    tenant_id          uuid not null references tenant(id),
    name               varchar(120) not null,
    contact_name       varchar(80),
    phone              varchar(20),
    email              varchar(120),
    gstin              varchar(15),
    address            varchar(300),
    payment_terms_days int not null default 0,
    notes              varchar(400),
    active             boolean not null default true,
    created_at         timestamptz not null default now(),
    updated_at         timestamptz not null default now()
);
create unique index uq_supplier_name on supplier(tenant_id, lower(name)) where active;

create table purchase_order (
    id               uuid primary key,
    tenant_id        uuid not null references tenant(id),
    outlet_id        uuid not null references outlet(id),
    supplier_id      uuid not null references supplier(id),
    po_no            varchar(30) not null,
    status           varchar(20) not null check (status in ('DRAFT','PENDING_APPROVAL','APPROVED','ORDERED','PARTIALLY_RECEIVED','RECEIVED','CANCELLED')),
    expected_date    date,
    notes            varchar(400),
    total            numeric(12,2) not null default 0,
    created_by       uuid references app_user(id),
    submitted_at     timestamptz,
    approved_by      uuid references app_user(id),
    approved_at      timestamptz,
    ordered_at       timestamptz,
    cancel_reason    varchar(200),
    version          bigint not null default 0,
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now(),
    unique (outlet_id, po_no)
);
create index ix_po_status on purchase_order(outlet_id, status);

create table purchase_order_item (
    id                uuid primary key,
    po_id             uuid not null references purchase_order(id) on delete cascade,
    ingredient_id     uuid not null references ingredient(id),
    quantity          numeric(14,4) not null check (quantity > 0),
    unit_price        numeric(12,4) not null check (unit_price >= 0),
    received_quantity numeric(14,4) not null default 0
);

create table goods_receipt (
    id                 uuid primary key,
    tenant_id          uuid not null references tenant(id),
    outlet_id          uuid not null references outlet(id),
    supplier_id        uuid not null references supplier(id),
    purchase_order_id  uuid references purchase_order(id),
    grn_no             varchar(30) not null,
    supplier_invoice_no varchar(40),
    invoice_date       date,
    total              numeric(12,2) not null,
    notes              varchar(400),
    client_request_id  varchar(80),
    created_by         uuid references app_user(id),
    created_at         timestamptz not null default now(),
    unique (outlet_id, grn_no),
    unique (tenant_id, client_request_id)
);
create index ix_grn_supplier on goods_receipt(supplier_id, created_at desc);

create table goods_receipt_item (
    id            uuid primary key,
    grn_id        uuid not null references goods_receipt(id) on delete cascade,
    ingredient_id uuid not null references ingredient(id),
    po_item_id    uuid references purchase_order_item(id),
    quantity      numeric(14,4) not null check (quantity > 0),
    unit_price    numeric(12,4) not null check (unit_price >= 0),
    batch_no      varchar(40),
    expiry_date   date
);
create index ix_grn_item_ingredient on goods_receipt_item(ingredient_id);

create table ingredient_price_change (
    id            uuid primary key,
    tenant_id     uuid not null references tenant(id),
    ingredient_id uuid not null references ingredient(id),
    supplier_id   uuid references supplier(id),
    grn_id        uuid references goods_receipt(id),
    old_cost      numeric(12,4) not null,
    new_cost      numeric(12,4) not null,
    created_at    timestamptz not null default now()
);
create index ix_price_change on ingredient_price_change(ingredient_id, created_at desc);

create table supplier_payment (
    id          uuid primary key,
    tenant_id   uuid not null references tenant(id),
    supplier_id uuid not null references supplier(id),
    amount      numeric(12,2) not null check (amount > 0),
    method      varchar(10) not null check (method in ('CASH','UPI','BANK','CHEQUE')),
    reference   varchar(60),
    paid_on     date not null,
    notes       varchar(200),
    created_by  uuid references app_user(id),
    created_at  timestamptz not null default now()
);
create index ix_supplier_payment on supplier_payment(supplier_id, paid_on desc);
