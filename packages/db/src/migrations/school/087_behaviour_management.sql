-- L7 WEL-02 / DSC-01: incident decisions and follow-ups on existing behaviour_incidents.
-- No parent/student disclosure columns. No invented severity scale or automatic sanctions.

ALTER TABLE behaviour_incidents
  ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES school_accounts (id) ON DELETE SET NULL;

ALTER TABLE behaviour_incidents
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open';

ALTER TABLE behaviour_incidents DROP CONSTRAINT IF EXISTS behaviour_incidents_status_check;
ALTER TABLE behaviour_incidents ADD CONSTRAINT behaviour_incidents_status_check
  CHECK (status IN ('open', 'decided'));

CREATE INDEX IF NOT EXISTS behaviour_incidents_assignee_idx
  ON behaviour_incidents (assigned_to, status);

CREATE TABLE IF NOT EXISTS behaviour_decisions (
  id UUID PRIMARY KEY,
  incident_id UUID NOT NULL REFERENCES behaviour_incidents (id) ON DELETE RESTRICT,
  outcome TEXT NOT NULL,
  confidential_notes TEXT,
  decided_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT behaviour_decisions_incident_uid UNIQUE (incident_id),
  CONSTRAINT behaviour_decisions_outcome_check CHECK (char_length(trim(outcome)) BETWEEN 2 AND 400),
  CONSTRAINT behaviour_decisions_notes_check CHECK (
    confidential_notes IS NULL OR char_length(confidential_notes) <= 4000
  )
);

CREATE TABLE IF NOT EXISTS behaviour_followups (
  id UUID PRIMARY KEY,
  incident_id UUID NOT NULL REFERENCES behaviour_incidents (id) ON DELETE RESTRICT,
  body TEXT NOT NULL,
  due_on DATE,
  status TEXT NOT NULL DEFAULT 'open',
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  completed_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  CONSTRAINT behaviour_followups_body_check CHECK (char_length(trim(body)) BETWEEN 2 AND 800),
  CONSTRAINT behaviour_followups_status_check CHECK (status IN ('open', 'done'))
);

CREATE INDEX IF NOT EXISTS behaviour_followups_incident_idx
  ON behaviour_followups (incident_id, created_at);
