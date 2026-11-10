-- Per-staff payroll entries on an existing period run.
-- Finance raises for school_admin approval; school_admin create is auto-approved.
-- Journal posting remains on payroll transfer (038/039).

CREATE TABLE IF NOT EXISTS payroll_entries (
  id UUID PRIMARY KEY,
  payroll_run_id UUID NOT NULL REFERENCES payroll_runs(id) ON DELETE RESTRICT,
  staff_id UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE RESTRICT,
  status TEXT NOT NULL,
  comments TEXT,
  gross_kobo BIGINT NOT NULL,
  deduction_kobo BIGINT NOT NULL,
  net_kobo BIGINT NOT NULL,
  submitted_by UUID REFERENCES school_accounts(id),
  submitted_at TIMESTAMPTZ,
  approved_by UUID REFERENCES school_accounts(id),
  approved_at TIMESTAMPTZ,
  declined_by UUID REFERENCES school_accounts(id),
  declined_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT payroll_entries_status_check
    CHECK (status IN ('pending_approval', 'approved', 'declined')),
  CONSTRAINT payroll_entries_gross_check CHECK (gross_kobo > 0),
  CONSTRAINT payroll_entries_deduction_check CHECK (deduction_kobo >= 0),
  CONSTRAINT payroll_entries_net_check CHECK (net_kobo = gross_kobo - deduction_kobo),
  CONSTRAINT payroll_entries_comments_len CHECK (comments IS NULL OR char_length(comments) <= 500)
);

CREATE UNIQUE INDEX IF NOT EXISTS payroll_entries_run_staff_uidx
  ON payroll_entries (payroll_run_id, staff_id);
CREATE INDEX IF NOT EXISTS payroll_entries_staff_idx ON payroll_entries (staff_id);
CREATE INDEX IF NOT EXISTS payroll_entries_status_idx ON payroll_entries (status);
