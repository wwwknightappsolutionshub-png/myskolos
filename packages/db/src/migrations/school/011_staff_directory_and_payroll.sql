-- HR-01 school-local staff directory fields + PAYR-01 draft payroll preparation.
-- Money is integer kobo with explicit currency (NGN launch default, not a legal rule).
-- No BVN, bank accounts, statutory tax/pension formulas, or paid/finalized payroll.
-- OD-10/OD-29/OD-40 remain OPEN. Draft runs only.

ALTER TABLE identifier_sequences DROP CONSTRAINT IF EXISTS identifier_sequences_kind_check;
ALTER TABLE identifier_sequences ADD CONSTRAINT identifier_sequences_kind_check
  CHECK (kind IN ('application', 'student', 'staff', 'invoice', 'payment', 'receipt', 'payroll'));

ALTER TABLE staff_profiles
  ADD COLUMN IF NOT EXISTS job_title TEXT,
  ADD COLUMN IF NOT EXISTS department TEXT,
  ADD COLUMN IF NOT EXISTS started_on DATE,
  ADD COLUMN IF NOT EXISTS ended_on DATE;

ALTER TABLE staff_profiles DROP CONSTRAINT IF EXISTS staff_profiles_dates_check;
ALTER TABLE staff_profiles ADD CONSTRAINT staff_profiles_dates_check
  CHECK (ended_on IS NULL OR started_on IS NULL OR ended_on >= started_on);

CREATE TABLE IF NOT EXISTS pay_periods (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT pay_periods_name_nonempty CHECK (length(trim(name)) > 0),
  CONSTRAINT pay_periods_range_check CHECK (ends_on >= starts_on)
);

CREATE UNIQUE INDEX IF NOT EXISTS pay_periods_range_uidx ON pay_periods (starts_on, ends_on);
CREATE UNIQUE INDEX IF NOT EXISTS pay_periods_name_uidx ON pay_periods (lower(trim(name)));

CREATE TABLE IF NOT EXISTS staff_pay_items (
  id UUID PRIMARY KEY,
  staff_id UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL,
  code TEXT NOT NULL,
  description TEXT NOT NULL,
  amount_kobo BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT staff_pay_items_kind_check CHECK (kind IN ('earning', 'deduction')),
  CONSTRAINT staff_pay_items_code_nonempty CHECK (length(trim(code)) > 0),
  CONSTRAINT staff_pay_items_desc_nonempty CHECK (length(trim(description)) > 0),
  CONSTRAINT staff_pay_items_amount_check CHECK (amount_kobo > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS staff_pay_items_code_uidx
  ON staff_pay_items (staff_id, kind, lower(trim(code)));

CREATE TABLE IF NOT EXISTS payroll_runs (
  id UUID PRIMARY KEY,
  pay_period_id UUID NOT NULL REFERENCES pay_periods(id) ON DELETE RESTRICT,
  run_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  currency TEXT NOT NULL DEFAULT 'NGN',
  calculation_policy_id TEXT NOT NULL DEFAULT 'myskolos.payroll.configured.v1',
  policy_approval TEXT NOT NULL DEFAULT 'unapproved_engineering_default',
  gross_kobo BIGINT NOT NULL DEFAULT 0,
  deduction_kobo BIGINT NOT NULL DEFAULT 0,
  net_kobo BIGINT NOT NULL DEFAULT 0,
  calculated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT payroll_runs_number_nonempty CHECK (length(trim(run_number)) > 0),
  CONSTRAINT payroll_runs_status_check CHECK (status IN ('draft')),
  CONSTRAINT payroll_runs_currency_check CHECK (currency = 'NGN'),
  CONSTRAINT payroll_runs_gross_check CHECK (gross_kobo >= 0),
  CONSTRAINT payroll_runs_deduction_check CHECK (deduction_kobo >= 0),
  CONSTRAINT payroll_runs_net_check CHECK (net_kobo = gross_kobo - deduction_kobo)
);

CREATE UNIQUE INDEX IF NOT EXISTS payroll_runs_period_uidx ON payroll_runs (pay_period_id);
CREATE UNIQUE INDEX IF NOT EXISTS payroll_runs_number_uidx ON payroll_runs (lower(run_number));

CREATE TABLE IF NOT EXISTS payroll_lines (
  id UUID PRIMARY KEY,
  payroll_run_id UUID NOT NULL REFERENCES payroll_runs(id) ON DELETE RESTRICT,
  staff_id UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL,
  code TEXT NOT NULL,
  description TEXT NOT NULL,
  amount_kobo BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT payroll_lines_kind_check CHECK (kind IN ('earning', 'deduction')),
  CONSTRAINT payroll_lines_amount_check CHECK (amount_kobo > 0)
);

CREATE INDEX IF NOT EXISTS payroll_lines_run_idx ON payroll_lines (payroll_run_id);
CREATE INDEX IF NOT EXISTS payroll_lines_staff_idx ON payroll_lines (staff_id);
