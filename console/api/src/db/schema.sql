-- Navirack Cloud console schema v1. Idempotent: every statement uses IF NOT EXISTS / ON CONFLICT.
-- Money is stored in integer cents (XOF amounts too: 1 XOF = 100 cents, see README).

-- ---------------------------------------------------------------- staff and authentication
CREATE TABLE IF NOT EXISTS staff (
  id             SERIAL PRIMARY KEY,
  email          TEXT NOT NULL,
  name           TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('owner','admin','support','finance','readonly')),
  -- TOTP secret encrypted with APP_KEY (AES-256-GCM); confirmed once a first code was checked.
  totp_secret    TEXT,
  totp_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  totp_last_step BIGINT,
  disabled       BOOLEAN NOT NULL DEFAULT FALSE,
  invited_by     INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  last_login_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS staff_email ON staff (lower(email));

-- stage: mfa (first factor done, second factor pending), enrol (first factor done, no second factor yet:
-- only enrolment routes), full (signed in).
CREATE TABLE IF NOT EXISTS staff_sessions (
  token_hash   TEXT PRIMARY KEY,
  staff_id     INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  stage        TEXT NOT NULL CHECK (stage IN ('mfa','enrol','full')),
  csrf         TEXT NOT NULL,
  mfa_failures INTEGER NOT NULL DEFAULT 0,
  ip           TEXT,
  user_agent   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS staff_sessions_staff ON staff_sessions (staff_id);

CREATE TABLE IF NOT EXISTS login_codes (
  id         SERIAL PRIMARY KEY,
  staff_id   INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  ip         TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  used_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS login_codes_staff ON login_codes (staff_id);

CREATE TABLE IF NOT EXISTS auth_throttle (
  kind TEXT NOT NULL,
  key  TEXT NOT NULL,
  at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_throttle_lookup ON auth_throttle (kind, key, at);

CREATE TABLE IF NOT EXISTS passkeys (
  id            SERIAL PRIMARY KEY,
  staff_id      INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key    TEXT NOT NULL,
  counter       BIGINT NOT NULL DEFAULT 0,
  transports    TEXT[] NOT NULL DEFAULT '{}',
  name          TEXT NOT NULL,
  device_type   TEXT,
  backed_up     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at  TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS webauthn_challenges (
  challenge  TEXT PRIMARY KEY,
  purpose    TEXT NOT NULL CHECK (purpose IN ('register','login','second_factor')),
  staff_id   INTEGER REFERENCES staff(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- customers
CREATE TABLE IF NOT EXISTS customers (
  id                  SERIAL PRIMARY KEY,
  email               TEXT NOT NULL,
  name                TEXT NOT NULL,
  company             TEXT,
  country             TEXT CHECK (country IS NULL OR country ~ '^[A-Z]{2}$'),
  phone               TEXT,
  status              TEXT NOT NULL DEFAULT 'trialing' CHECK (status IN ('trialing','active','past_due','suspended','closed')),
  tags                TEXT[] NOT NULL DEFAULT '{}',
  mfa_enabled         BOOLEAN NOT NULL DEFAULT FALSE,
  last_login_at       TIMESTAMPTZ,
  suspended_at        TIMESTAMPTZ,
  suspend_reason      TEXT,
  -- true when the billing engine suspended the account (lifted automatically once paid).
  suspended_by_dunning BOOLEAN NOT NULL DEFAULT FALSE,
  closed_at           TIMESTAMPTZ,
  close_reason        TEXT,
  purge_after         TIMESTAMPTZ,
  is_demo             BOOLEAN NOT NULL DEFAULT FALSE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS customers_email ON customers (lower(email));
CREATE INDEX IF NOT EXISTS customers_status ON customers (status);

CREATE TABLE IF NOT EXISTS customer_notes (
  id          SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  staff_id    INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  author      TEXT NOT NULL,
  body        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_notes_customer ON customer_notes (customer_id);

-- Timeline of a customer. visible_to_customer marks what the customer's panel shows (e.g. impersonation).
CREATE TABLE IF NOT EXISTS customer_events (
  id                  SERIAL PRIMARY KEY,
  customer_id         INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  kind                TEXT NOT NULL,
  message             TEXT NOT NULL,
  details             JSONB NOT NULL DEFAULT '{}',
  visible_to_customer BOOLEAN NOT NULL DEFAULT FALSE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_events_customer ON customer_events (customer_id, created_at DESC);

-- Credit balance: positive rows are credits granted, negative rows are credits applied to an invoice.
CREATE TABLE IF NOT EXISTS credits (
  id          SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL,
  currency    TEXT NOT NULL,
  reason      TEXT NOT NULL,
  invoice_id  INTEGER,
  staff_id    INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS credits_customer ON credits (customer_id, currency);

-- ---------------------------------------------------------------- plans and subscriptions
CREATE TABLE IF NOT EXISTS plans (
  id                 SERIAL PRIMARY KEY,
  code               TEXT NOT NULL UNIQUE,
  name               TEXT NOT NULL,
  base_cents         INTEGER NOT NULL CHECK (base_cents >= 0),
  included_servers   INTEGER NOT NULL CHECK (included_servers >= 0),
  extra_server_cents INTEGER NOT NULL CHECK (extra_server_cents >= 0),
  currency           TEXT NOT NULL DEFAULT 'USD',
  interval           TEXT NOT NULL DEFAULT 'month' CHECK (interval IN ('month','year')),
  active             BOOLEAN NOT NULL DEFAULT TRUE,
  edition            TEXT NOT NULL DEFAULT 'cloud' CHECK (edition IN ('cloud','hosting')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO plans (code, name, base_cents, included_servers, extra_server_cents, currency, interval, edition)
  VALUES ('cloud-standard', 'Cloud Standard', 1000, 3, 199, 'USD', 'month', 'cloud') ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS subscriptions (
  id                   SERIAL PRIMARY KEY,
  customer_id          INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  plan_id              INTEGER NOT NULL REFERENCES plans(id),
  status               TEXT NOT NULL CHECK (status IN ('trialing','active','past_due','canceled')),
  servers_billed       INTEGER NOT NULL DEFAULT 0,
  amount_cents         INTEGER NOT NULL DEFAULT 0,
  currency             TEXT NOT NULL,
  current_period_start TIMESTAMPTZ NOT NULL,
  current_period_end   TIMESTAMPTZ NOT NULL,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  canceled_at          TIMESTAMPTZ,
  cancel_reason        TEXT,
  provider             TEXT NOT NULL DEFAULT 'manual' CHECK (provider IN ('polar','paddle','paystack','cinetpay','manual','fake')),
  provider_ref         TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS subscriptions_customer ON subscriptions (customer_id);
CREATE INDEX IF NOT EXISTS subscriptions_period_end ON subscriptions (current_period_end) WHERE status <> 'canceled';

-- ---------------------------------------------------------------- invoices and payments
CREATE TABLE IF NOT EXISTS invoice_sequences (
  prefix TEXT NOT NULL,
  year   INTEGER NOT NULL,
  last   INTEGER NOT NULL,
  PRIMARY KEY (prefix, year)
);

CREATE TABLE IF NOT EXISTS invoices (
  id              SERIAL PRIMARY KEY,
  number          TEXT NOT NULL UNIQUE,
  customer_id     INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  subscription_id INTEGER REFERENCES subscriptions(id) ON DELETE SET NULL,
  status          TEXT NOT NULL CHECK (status IN ('draft','open','paid','void','uncollectible')),
  total_cents     INTEGER NOT NULL,
  currency        TEXT NOT NULL,
  period_start    TIMESTAMPTZ,
  period_end      TIMESTAMPTZ,
  issued_at       TIMESTAMPTZ,
  due_at          TIMESTAMPTZ,
  paid_at         TIMESTAMPTZ,
  voided_at       TIMESTAMPTZ,
  -- dunning: number of collection attempts made and when the next one is due (null: none planned).
  attempts        INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ,
  billing_details JSONB NOT NULL DEFAULT '{}',
  is_demo         BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invoices_customer ON invoices (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS invoices_open ON invoices (next_attempt_at) WHERE status = 'open';
-- One renewal invoice per subscription period (the daily job may run more than once).
CREATE UNIQUE INDEX IF NOT EXISTS invoices_period ON invoices (subscription_id, period_start) WHERE subscription_id IS NOT NULL AND period_start IS NOT NULL AND billing_details->>'kind' = 'renewal';

CREATE TABLE IF NOT EXISTS invoice_lines (
  id          SERIAL PRIMARY KEY,
  invoice_id  INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  label       TEXT NOT NULL,
  quantity    INTEGER NOT NULL,
  unit_cents  INTEGER NOT NULL,
  total_cents INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS invoice_lines_invoice ON invoice_lines (invoice_id, position);

CREATE TABLE IF NOT EXISTS payments (
  id             SERIAL PRIMARY KEY,
  customer_id    INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  invoice_id     INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
  amount_cents   INTEGER NOT NULL,
  refunded_cents INTEGER NOT NULL DEFAULT 0,
  currency       TEXT NOT NULL,
  provider       TEXT NOT NULL,
  provider_ref   TEXT,
  method         TEXT NOT NULL CHECK (method IN ('card','mobile_money','bank','manual')),
  status         TEXT NOT NULL CHECK (status IN ('succeeded','failed','refunded','pending')),
  failure_reason TEXT,
  is_demo        BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_customer ON payments (customer_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS payments_provider_ref ON payments (provider, provider_ref) WHERE provider_ref IS NOT NULL AND status <> 'failed';

CREATE TABLE IF NOT EXISTS refunds (
  id           SERIAL PRIMARY KEY,
  payment_id   INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  reason       TEXT NOT NULL,
  provider_ref TEXT,
  staff_id     INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Provider webhook deliveries already processed (idempotency by provider event id).
CREATE TABLE IF NOT EXISTS webhook_events (
  provider    TEXT NOT NULL,
  event_id    TEXT NOT NULL,
  type        TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, event_id)
);

-- ---------------------------------------------------------------- panels and servers
CREATE TABLE IF NOT EXISTS panels (
  id             SERIAL PRIMARY KEY,
  customer_id    INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  url            TEXT NOT NULL,
  version        TEXT,
  target_version TEXT,
  status         TEXT NOT NULL DEFAULT 'provisioning' CHECK (status IN ('provisioning','running','upgrading','restarting','offline','error')),
  region         TEXT,
  read_only      BOOLEAN NOT NULL DEFAULT FALSE,
  -- argon2id hash of the panel's ingestion token (gsmp_<id>_<secret>).
  token_hash     TEXT,
  last_seen_at   TIMESTAMPTZ,
  is_demo        BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS panels_customer ON panels (customer_id);

-- Orders for a panel, delivered in the answer to its next heartbeat.
CREATE TABLE IF NOT EXISTS panel_commands (
  id           SERIAL PRIMARY KEY,
  panel_id     INTEGER NOT NULL REFERENCES panels(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('upgrade','restart','read_only')),
  payload      JSONB NOT NULL DEFAULT '{}',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  delivered_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS panel_commands_pending ON panel_commands (panel_id) WHERE delivered_at IS NULL;

CREATE TABLE IF NOT EXISTS servers (
  id            SERIAL PRIMARY KEY,
  customer_id   INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  panel_id      INTEGER REFERENCES panels(id) ON DELETE CASCADE,
  -- server id inside the customer's panel
  external_id   TEXT NOT NULL,
  name          TEXT NOT NULL,
  ip            TEXT,
  region        TEXT,
  status        TEXT NOT NULL DEFAULT 'provisioning' CHECK (status IN ('online','offline','provisioning','error')),
  agent_version TEXT,
  panel_version TEXT,
  sites_count   INTEGER NOT NULL DEFAULT 0,
  cpu_pct       REAL,
  mem_pct       REAL,
  disk_pct      REAL,
  last_seen_at  TIMESTAMPTZ,
  -- set when the panel stops reporting the server (removed): no longer billed.
  removed_at    TIMESTAMPTZ,
  is_demo       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (panel_id, external_id)
);
CREATE INDEX IF NOT EXISTS servers_customer ON servers (customer_id);

-- One-time impersonation links (60 s). Only the hash of the jti is stored.
CREATE TABLE IF NOT EXISTS impersonation_tokens (
  jti_hash    TEXT PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  panel_id    INTEGER NOT NULL REFERENCES panels(id) ON DELETE CASCADE,
  staff_id    INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  reason      TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  used_ip     TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- hosting-provider licences
CREATE TABLE IF NOT EXISTS licences (
  id               SERIAL PRIMARY KEY,
  licence_id       TEXT NOT NULL UNIQUE,
  licensee         TEXT NOT NULL,
  customer_id      INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  edition          TEXT NOT NULL DEFAULT 'hosting',
  max_servers      INTEGER NOT NULL CHECK (max_servers >= 1),
  features         TEXT[] NOT NULL DEFAULT '{}',
  months           INTEGER NOT NULL,
  -- unsigned request (JSON text) handed to the offline signer, then the signed file once uploaded.
  request_json     TEXT NOT NULL,
  signed_file      TEXT,
  kid              TEXT,
  issued_at        TIMESTAMPTZ,
  expires_at       TIMESTAMPTZ NOT NULL,
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','expired','revoked')),
  servers_reported INTEGER,
  revoked_at       TIMESTAMPTZ,
  revoke_reason    TEXT,
  created_by       INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  is_demo          BOOLEAN NOT NULL DEFAULT FALSE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- alerts, audit, settings
CREATE TABLE IF NOT EXISTS alerts (
  id          SERIAL PRIMARY KEY,
  level       TEXT NOT NULL CHECK (level IN ('info','warning','critical')),
  kind        TEXT NOT NULL,
  message     TEXT NOT NULL,
  target      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  resolved_by INTEGER REFERENCES staff(id) ON DELETE SET NULL
);
-- At most one open alert per kind and target.
CREATE UNIQUE INDEX IF NOT EXISTS alerts_open ON alerts (kind, target) WHERE resolved_at IS NULL;

CREATE TABLE IF NOT EXISTS audit_log (
  id          BIGSERIAL PRIMARY KEY,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_id    INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  -- copied so that the log stays readable after a staff member is deleted; "system" for jobs.
  actor       TEXT NOT NULL,
  action      TEXT NOT NULL,
  target      TEXT,
  ip          TEXT,
  details     JSONB NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS audit_log_at ON audit_log (at DESC);
CREATE INDEX IF NOT EXISTS audit_log_action ON audit_log (action);

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- ---------------------------------------------------------------- schema 2: the hosting edition id became "hosting" (was "hebergeurs")
ALTER TABLE plans DROP CONSTRAINT IF EXISTS plans_edition_check;
UPDATE plans SET edition='hosting' WHERE edition='hebergeurs';
ALTER TABLE plans ADD CONSTRAINT plans_edition_check CHECK (edition IN ('cloud','hosting'));
ALTER TABLE licences ALTER COLUMN edition SET DEFAULT 'hosting';
UPDATE licences SET edition='hosting', request_json=replace(request_json, '"edition":"hebergeurs"', '"edition":"hosting"') WHERE edition='hebergeurs';
-- ---------------------------------------------------------------- schema 3: customer sign-up and customer portal
ALTER TABLE customers ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS signup_ip TEXT;
ALTER TABLE panels ADD COLUMN IF NOT EXISTS label TEXT;

-- Customer sign-in: one-time code by e-mail, then a portal session (cookie nvc_session).
CREATE TABLE IF NOT EXISTS customer_login_codes (
  id          SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  code_hash   TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  ip          TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  used_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS customer_login_codes_customer ON customer_login_codes (customer_id);

CREATE TABLE IF NOT EXISTS customer_sessions (
  token_hash   TEXT PRIMARY KEY,
  customer_id  INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  csrf         TEXT NOT NULL,
  ip           TEXT,
  user_agent   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS customer_sessions_customer ON customer_sessions (customer_id);
-- ---------------------------------------------------------------- schema 4: server load history (customer fleet view)
-- One sample per server every 5 minutes at most, from the heartbeats; kept 7 days.
CREATE TABLE IF NOT EXISTS server_samples (
  server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  at        TIMESTAMPTZ NOT NULL,
  status    TEXT NOT NULL,
  cpu_pct   REAL,
  mem_pct   REAL,
  disk_pct  REAL,
  PRIMARY KEY (server_id, at)
);
CREATE INDEX IF NOT EXISTS server_samples_at ON server_samples (at)
