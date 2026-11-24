CREATE TABLE participants (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL,
    keycloak_client_id  TEXT NOT NULL UNIQUE,
    webhook_url         TEXT NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE cycles (
    id         BIGSERIAL PRIMARY KEY,
    status     TEXT NOT NULL CHECK (status IN ('OPEN', 'CLOSING', 'CLOSED')),
    opened_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    closed_at  TIMESTAMPTZ
);

CREATE UNIQUE INDEX cycles_one_open ON cycles ((status)) WHERE status = 'OPEN';

CREATE TABLE payments (
    id                  UUID PRIMARY KEY,
    reference           TEXT NOT NULL UNIQUE,
    sender_id           TEXT NOT NULL REFERENCES participants(id),
    receiver_id         TEXT NOT NULL REFERENCES participants(id),
    amount              BIGINT NOT NULL CHECK (amount > 0),
    currency            CHAR(3) NOT NULL DEFAULT 'XOF',
    cycle_id            BIGINT NOT NULL REFERENCES cycles(id),
    status              TEXT NOT NULL CHECK (status in ('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'SETTLED')),
    rejection_reason    TEXT,
    idempotency_key     TEXT NOT NULL,
    request_hash        TEXT NOT NULL,
    blnk_transaction_id TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    
    CHECK (sender_id <> receiver_id),
    UNIQUE (sender_id, idempotency_key)
);

CREATE INDEX payments_cycle_status ON payments (cycle_id, status);

CREATE TABLE outbox_events (
    id                BIGSERIAL PRIMARY KEY,
    participant_id    TEXT NOT NULL REFERENCES participants(id),
    type              TEXT NOT NULL,
    payload           JSONB NOT NULL,
    status            TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'DELIVERED')),
    attempts           INT NOT NULL DEFAULT 0,
    next_attempt_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    delivered_at      TIMESTAMPTZ
);

CREATE INDEX outbox_pending ON outbox_events (next_attempt_at) WHERE status = 'PENDING';

CREATE TABLE settlement_files (
    cycle_id     BIGINT PRIMARY KEY REFERENCES cycles(id),
    content      JSONB NOT NULL,
    checksum     TEXT NOT NULL,
    generated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
    id         BIGSERIAL PRIMARY KEY,
    actor      TEXT NOT NULL,
    roles      TEXT[] NOT NULL,
    action     TEXT NOT NULL,
    resource   TEXT,
    outcome    TEXT NOT NULL CHECK (outcome in ('ALLOWED', 'DENIED')),
    reason     TEXT,
    created_at TIMESTAMPTZ NOT NULL
);

