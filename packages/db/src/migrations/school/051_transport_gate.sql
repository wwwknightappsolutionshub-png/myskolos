-- Printed-QR gate: staff identify/clock and parent onboard/offboard events.

CREATE TABLE IF NOT EXISTS transport_gate_sessions (
  id UUID PRIMARY KEY,
  token_hash TEXT NOT NULL,
  kind TEXT NOT NULL,
  account_id UUID REFERENCES school_accounts(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT transport_gate_sessions_kind_check CHECK (kind IN ('driver', 'bus_coordinator', 'parent')),
  CONSTRAINT transport_gate_sessions_name_check CHECK (length(trim(display_name)) > 0 AND length(display_name) <= 160)
);
CREATE UNIQUE INDEX IF NOT EXISTS transport_gate_sessions_token_uidx ON transport_gate_sessions (token_hash);
CREATE INDEX IF NOT EXISTS transport_gate_sessions_exp_idx ON transport_gate_sessions (expires_at);

CREATE TABLE IF NOT EXISTS transport_gate_clocks (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT transport_gate_clocks_kind_check CHECK (kind IN ('clock_in', 'clock_out'))
);
CREATE INDEX IF NOT EXISTS transport_gate_clocks_account_idx
  ON transport_gate_clocks (account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS transport_gate_student_events (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  student_name TEXT NOT NULL,
  action TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT transport_gate_student_action_check CHECK (action IN ('onboard', 'offboard')),
  CONSTRAINT transport_gate_student_name_check CHECK (length(trim(student_name)) > 0 AND length(student_name) <= 160)
);
CREATE INDEX IF NOT EXISTS transport_gate_student_events_day_idx
  ON transport_gate_student_events (created_at DESC);
