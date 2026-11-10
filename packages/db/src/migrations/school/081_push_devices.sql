-- Slice 4: school-local Web Push device registry + lab outbox.
-- Endpoints live only in this school's database. Lock-screen copy is generic (no PII).

CREATE TABLE IF NOT EXISTS push_devices (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE CASCADE,
  session_id UUID REFERENCES school_sessions(id) ON DELETE SET NULL,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT push_devices_endpoint_nonempty CHECK (length(trim(endpoint)) > 8),
  CONSTRAINT push_devices_keys_nonempty CHECK (
    length(trim(p256dh)) > 8 AND length(trim(auth)) > 8
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS push_devices_endpoint_uidx ON push_devices (endpoint);
CREATE INDEX IF NOT EXISTS push_devices_account_idx ON push_devices (account_id);
CREATE INDEX IF NOT EXISTS push_devices_session_idx ON push_devices (session_id);

CREATE TABLE IF NOT EXISTS push_outbox (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE CASCADE,
  device_id UUID REFERENCES push_devices(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  href TEXT NOT NULL,
  kind TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT push_outbox_title_generic_len CHECK (length(trim(title)) BETWEEN 1 AND 80),
  CONSTRAINT push_outbox_href_app CHECK (href LIKE '/app/%')
);

CREATE INDEX IF NOT EXISTS push_outbox_account_idx ON push_outbox (account_id, created_at DESC);
