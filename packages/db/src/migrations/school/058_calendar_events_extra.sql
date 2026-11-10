ALTER TABLE calendar_events
  ADD COLUMN IF NOT EXISTS ends_on DATE,
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'event',
  ADD COLUMN IF NOT EXISTS show_on_website BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ask_reply BOOLEAN NOT NULL DEFAULT false;

UPDATE calendar_events SET ends_on = event_date WHERE ends_on IS NULL;

ALTER TABLE calendar_events
  DROP CONSTRAINT IF EXISTS calendar_events_category_check;
ALTER TABLE calendar_events
  ADD CONSTRAINT calendar_events_category_check
  CHECK (category IN ('event', 'exam', 'sports', 'meeting', 'other'));

CREATE TABLE IF NOT EXISTS calendar_hidden_holidays (
  holiday_code TEXT PRIMARY KEY,
  hidden_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  hidden_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT calendar_hidden_holidays_code_check CHECK (length(trim(holiday_code)) > 0 AND length(holiday_code) <= 80)
);
