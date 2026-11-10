-- L5 HR leave (HR-02 slice): applications, school_admin decide, configurable types.
-- Not GET /hr/admin, not payroll/attendance side effects, not statutory Nigerian leave law.

CREATE TABLE IF NOT EXISTS leave_types (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  entitlement_days_per_year INT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT leave_types_code_check CHECK (length(trim(code)) BETWEEN 2 AND 16),
  CONSTRAINT leave_types_name_check CHECK (length(trim(name)) BETWEEN 2 AND 80),
  CONSTRAINT leave_types_days_check CHECK (entitlement_days_per_year BETWEEN 0 AND 366)
);

CREATE UNIQUE INDEX IF NOT EXISTS leave_types_code_uidx ON leave_types (lower(code));

CREATE TABLE IF NOT EXISTS leave_requests (
  id UUID PRIMARY KEY,
  staff_profile_id UUID NOT NULL REFERENCES staff_profiles (id) ON DELETE RESTRICT,
  leave_type_id UUID NOT NULL REFERENCES leave_types (id) ON DELETE RESTRICT,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  days INT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  requested_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  decided_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  decision_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT leave_requests_range_check CHECK (ends_on >= starts_on),
  CONSTRAINT leave_requests_days_check CHECK (days >= 1 AND days <= 366),
  CONSTRAINT leave_requests_reason_check CHECK (char_length(reason) BETWEEN 2 AND 800),
  CONSTRAINT leave_requests_status_check CHECK (status IN ('pending', 'approved', 'rejected'))
);

CREATE INDEX IF NOT EXISTS leave_requests_staff_idx ON leave_requests (staff_profile_id, starts_on DESC);
CREATE INDEX IF NOT EXISTS leave_requests_status_idx ON leave_requests (status, created_at DESC);

CREATE TABLE IF NOT EXISTS leave_request_events (
  id UUID PRIMARY KEY,
  leave_request_id UUID NOT NULL REFERENCES leave_requests (id) ON DELETE CASCADE,
  actor_account_id UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT leave_request_events_action_check CHECK (action IN ('apply', 'approve', 'reject'))
);

CREATE INDEX IF NOT EXISTS leave_request_events_req_idx
  ON leave_request_events (leave_request_id, created_at);
