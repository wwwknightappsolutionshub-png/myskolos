-- First-login clock + idempotent onboarding reminder receipts (day3 / day7).
-- Reminder clock starts at first_login_at, not provision time.

ALTER TABLE school_accounts
  ADD COLUMN IF NOT EXISTS first_login_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS onboarding_reminder_dispatches (
  id UUID PRIMARY KEY,
  milestone TEXT NOT NULL,
  channel TEXT NOT NULL,
  recipient_account_id UUID REFERENCES school_accounts(id) ON DELETE SET NULL,
  dispatched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  receipt_key TEXT NOT NULL,
  CONSTRAINT onboarding_reminder_milestone_check CHECK (milestone IN ('day3', 'day7')),
  CONSTRAINT onboarding_reminder_channel_check CHECK (channel IN ('email', 'whatsapp', 'in_app')),
  CONSTRAINT onboarding_reminder_receipt_uidx UNIQUE (receipt_key)
);

CREATE INDEX IF NOT EXISTS onboarding_reminder_dispatches_milestone_idx
  ON onboarding_reminder_dispatches (milestone, channel);
