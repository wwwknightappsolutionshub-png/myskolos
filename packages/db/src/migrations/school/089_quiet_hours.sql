-- L10 OD-26 LOCAL-DEFAULT: configurable quiet hours (not a frozen statutory comms policy).
-- School policy row (account_id IS NULL) plus optional per-account override.
-- Time zone is Africa/Lagos (no DST) — same civil-day convention as attendance.
-- Interruptive delivery (inbox visibility, push outbox, family announcement email) is deferred,
-- not suppressed. Auth/reset email stays on its own path.

CREATE TABLE IF NOT EXISTS notification_quiet_hours (
  id UUID PRIMARY KEY,
  account_id UUID UNIQUE REFERENCES school_accounts (id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT true,
  starts_at TIME NOT NULL DEFAULT TIME '21:00',
  ends_at TIME NOT NULL DEFAULT TIME '06:00',
  time_zone TEXT NOT NULL DEFAULT 'Africa/Lagos',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  CONSTRAINT notification_quiet_hours_tz_check CHECK (time_zone = 'Africa/Lagos'),
  CONSTRAINT notification_quiet_hours_span_check CHECK (starts_at <> ends_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS notification_quiet_hours_school_uidx
  ON notification_quiet_hours ((TRUE))
  WHERE account_id IS NULL;

INSERT INTO notification_quiet_hours (id, account_id, enabled, starts_at, ends_at, time_zone)
VALUES ('00000000-0000-4000-8000-000000000026', NULL, true, TIME '21:00', TIME '06:00', 'Africa/Lagos')
ON CONFLICT DO NOTHING;

ALTER TABLE in_app_notifications
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'available',
  ADD COLUMN IF NOT EXISTS available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS released_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS quiet_hours_applied BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS urgent_bypass BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE in_app_notifications DROP CONSTRAINT IF EXISTS in_app_notifications_qh_status;
ALTER TABLE in_app_notifications
  ADD CONSTRAINT in_app_notifications_qh_status
  CHECK (status IN ('deferred', 'available', 'failed'));

CREATE INDEX IF NOT EXISTS in_app_notifications_deferred_idx
  ON in_app_notifications (available_at)
  WHERE status = 'deferred';

CREATE TABLE IF NOT EXISTS notification_channel_outbox (
  id UUID PRIMARY KEY,
  account_id UUID REFERENCES school_accounts (id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  purpose TEXT NOT NULL,
  address TEXT NOT NULL,
  subject TEXT,
  body TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT '',
  source_id TEXT NOT NULL DEFAULT '',
  available_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'deferred',
  released_at TIMESTAMPTZ,
  last_error TEXT,
  attempts INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT notification_channel_outbox_channel_check CHECK (channel IN ('email', 'sms')),
  CONSTRAINT notification_channel_outbox_status_check CHECK (status IN ('deferred', 'released', 'failed', 'skipped')),
  CONSTRAINT notification_channel_outbox_purpose_check CHECK (length(trim(purpose)) BETWEEN 1 AND 80),
  CONSTRAINT notification_channel_outbox_address_check CHECK (length(trim(address)) BETWEEN 3 AND 320),
  CONSTRAINT notification_channel_outbox_dedupe UNIQUE (channel, purpose, address, source_type, source_id)
);

CREATE INDEX IF NOT EXISTS notification_channel_outbox_due_idx
  ON notification_channel_outbox (available_at)
  WHERE status = 'deferred';
