-- Accounts & Ledger: catalog, charges, standing discounts, expenses,
-- debtor-risk snapshots, reminders, finance holds, payroll approve/transfer, PAYE.
-- Owner-approved school policy (OD-40/OD-31/OD-28 closed by product owner 2026-11-01).
-- Money remains integer kobo, currency NGN. Posted fee records stay immutable.

ALTER TABLE identifier_sequences DROP CONSTRAINT IF EXISTS identifier_sequences_kind_check;
ALTER TABLE identifier_sequences ADD CONSTRAINT identifier_sequences_kind_check
  CHECK (kind IN (
    'application', 'student', 'staff', 'invoice', 'payment', 'receipt', 'payroll',
    'announcement', 'document', 'import', 'refund', 'expense'
  ));

ALTER TABLE student_invoices
  ADD COLUMN IF NOT EXISTS invoice_kind TEXT NOT NULL DEFAULT 'term';

ALTER TABLE student_invoices DROP CONSTRAINT IF EXISTS invoice_kind_check;
ALTER TABLE student_invoices ADD CONSTRAINT invoice_kind_check
  CHECK (invoice_kind IN ('term', 'supplementary'));

DROP INDEX IF EXISTS student_invoices_billing_scope_uidx;
CREATE UNIQUE INDEX IF NOT EXISTS student_invoices_term_scope_uidx
  ON student_invoices (student_id, fee_schedule_id)
  WHERE status = 'issued' AND invoice_kind = 'term';

CREATE TABLE IF NOT EXISTS fee_categories (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT fee_categories_name_check CHECK (length(trim(name)) > 0 AND length(name) <= 120)
);
CREATE UNIQUE INDEX IF NOT EXISTS fee_categories_name_uidx ON fee_categories (lower(name));

CREATE TABLE IF NOT EXISTS fee_catalog_items (
  id UUID PRIMARY KEY,
  category_id UUID NOT NULL REFERENCES fee_categories(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  amount_kobo BIGINT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  grade_level_id UUID REFERENCES grade_levels(id) ON DELETE RESTRICT,
  class_arm_id UUID REFERENCES class_arms(id) ON DELETE RESTRICT,
  academic_year_id UUID REFERENCES academic_years(id) ON DELETE RESTRICT,
  academic_term_id UUID REFERENCES academic_terms(id) ON DELETE RESTRICT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT fee_catalog_name_check CHECK (length(trim(name)) > 0 AND length(name) <= 160),
  CONSTRAINT fee_catalog_amount_check CHECK (amount_kobo >= 0 AND amount_kobo <= 100000000000),
  CONSTRAINT fee_catalog_currency_check CHECK (currency = 'NGN')
);
CREATE INDEX IF NOT EXISTS fee_catalog_items_category_idx ON fee_catalog_items (category_id);

CREATE TABLE IF NOT EXISTS student_charges (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  academic_term_id UUID NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,
  class_group_id UUID NOT NULL REFERENCES class_groups(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  amount_kobo BIGINT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  status TEXT NOT NULL DEFAULT 'pending',
  invoice_id UUID REFERENCES student_invoices(id) ON DELETE RESTRICT,
  invoiced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT student_charges_name_check CHECK (length(trim(name)) > 0 AND length(name) <= 160),
  CONSTRAINT student_charges_amount_check CHECK (amount_kobo > 0 AND amount_kobo <= 100000000000),
  CONSTRAINT student_charges_currency_check CHECK (currency = 'NGN'),
  CONSTRAINT student_charges_status_check CHECK (status IN ('pending', 'invoiced', 'cancelled'))
);
CREATE INDEX IF NOT EXISTS student_charges_student_idx ON student_charges (student_id, status);
CREATE INDEX IF NOT EXISTS student_charges_term_idx ON student_charges (academic_term_id, class_group_id);

CREATE TABLE IF NOT EXISTS student_fee_discount_rules (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  target_kind TEXT NOT NULL,
  fee_category_id UUID REFERENCES fee_categories(id) ON DELETE RESTRICT,
  fee_catalog_item_id UUID REFERENCES fee_catalog_items(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL,
  basis_value BIGINT NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  reason TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT discount_rule_target_check CHECK (target_kind IN ('category', 'item')),
  CONSTRAINT discount_rule_kind_check CHECK (kind IN ('fixed', 'percent')),
  CONSTRAINT discount_rule_basis_check CHECK (basis_value > 0),
  CONSTRAINT discount_rule_dates_check CHECK (ends_on >= starts_on),
  CONSTRAINT discount_rule_reason_check CHECK (length(trim(reason)) >= 3 AND length(reason) <= 500),
  CONSTRAINT discount_rule_target_fk_check CHECK (
    (target_kind = 'category' AND fee_category_id IS NOT NULL AND fee_catalog_item_id IS NULL)
    OR (target_kind = 'item' AND fee_catalog_item_id IS NOT NULL AND fee_category_id IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS student_fee_discount_rules_student_idx
  ON student_fee_discount_rules (student_id, active);

CREATE TABLE IF NOT EXISTS expense_categories (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT expense_categories_name_check CHECK (length(trim(name)) > 0 AND length(name) <= 120)
);
CREATE UNIQUE INDEX IF NOT EXISTS expense_categories_name_uidx ON expense_categories (lower(name));

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY,
  expense_number TEXT NOT NULL,
  category_id UUID NOT NULL REFERENCES expense_categories(id) ON DELETE RESTRICT,
  amount_kobo BIGINT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  incurred_on DATE NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT expenses_number_check CHECK (length(trim(expense_number)) > 0),
  CONSTRAINT expenses_amount_check CHECK (amount_kobo > 0 AND amount_kobo <= 100000000000),
  CONSTRAINT expenses_currency_check CHECK (currency = 'NGN'),
  CONSTRAINT expenses_desc_check CHECK (description IS NULL OR length(description) <= 500)
);
CREATE UNIQUE INDEX IF NOT EXISTS expenses_number_uidx ON expenses (expense_number);
CREATE INDEX IF NOT EXISTS expenses_incurred_idx ON expenses (incurred_on);

CREATE TABLE IF NOT EXISTS debtor_risk_snapshots (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  academic_term_id UUID NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,
  as_of DATE NOT NULL,
  calculation_version TEXT NOT NULL,
  band TEXT NOT NULL,
  issued_count INTEGER NOT NULL,
  unpaid_count INTEGER NOT NULL,
  outstanding_kobo BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT debtor_risk_band_check CHECK (band IN ('too_new', 'low', 'medium', 'high', 'critical')),
  CONSTRAINT debtor_risk_counts_check CHECK (issued_count >= 0 AND unpaid_count >= 0 AND unpaid_count <= issued_count),
  CONSTRAINT debtor_risk_outstanding_check CHECK (outstanding_kobo >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS debtor_risk_snapshots_uidx
  ON debtor_risk_snapshots (student_id, academic_term_id, as_of, calculation_version);
CREATE INDEX IF NOT EXISTS debtor_risk_snapshots_term_idx ON debtor_risk_snapshots (academic_term_id, band);

CREATE TABLE IF NOT EXISTS fee_reminder_dispatches (
  id UUID PRIMARY KEY,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  academic_term_id UUID NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  invoice_id UUID NOT NULL REFERENCES student_invoices(id) ON DELETE RESTRICT,
  channel TEXT NOT NULL DEFAULT 'in_app',
  recipient_account_id UUID REFERENCES school_accounts(id) ON DELETE SET NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_on DATE NOT NULL DEFAULT CURRENT_DATE,
  sent_by UUID REFERENCES school_accounts(id),
  CONSTRAINT fee_reminder_channel_check CHECK (channel = 'in_app')
);
CREATE UNIQUE INDEX IF NOT EXISTS fee_reminder_dispatches_day_uidx
  ON fee_reminder_dispatches (invoice_id, recipient_account_id, sent_on);
CREATE INDEX IF NOT EXISTS fee_reminder_dispatches_term_idx
  ON fee_reminder_dispatches (academic_term_id, sent_at DESC);

CREATE TABLE IF NOT EXISTS finance_hold_policies (
  id UUID PRIMARY KEY,
  auto_block_portal BOOLEAN NOT NULL DEFAULT TRUE,
  auto_block_results BOOLEAN NOT NULL DEFAULT TRUE,
  auto_block_enrolment BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES school_accounts(id)
);

INSERT INTO finance_hold_policies (id, auto_block_portal, auto_block_results, auto_block_enrolment)
SELECT '00000000-0000-4000-8000-000000000038', TRUE, TRUE, TRUE
WHERE NOT EXISTS (SELECT 1 FROM finance_hold_policies);

CREATE TABLE IF NOT EXISTS finance_holds (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  scope TEXT NOT NULL,
  source TEXT NOT NULL,
  reason TEXT NOT NULL,
  starts_on DATE NOT NULL DEFAULT CURRENT_DATE,
  cleared_at TIMESTAMPTZ,
  cleared_by UUID REFERENCES school_accounts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT finance_holds_scope_check CHECK (scope IN ('portal', 'results', 'enrolment', 'all')),
  CONSTRAINT finance_holds_source_check CHECK (source IN ('arrears', 'manual')),
  CONSTRAINT finance_holds_reason_check CHECK (length(trim(reason)) >= 3 AND length(reason) <= 500)
);
CREATE INDEX IF NOT EXISTS finance_holds_student_idx
  ON finance_holds (student_id)
  WHERE cleared_at IS NULL;

-- Payroll lifecycle (owner-approved OD-40): draft → pending_approval → approved → transferred
ALTER TABLE payroll_runs
  ADD COLUMN IF NOT EXISTS submitted_by UUID REFERENCES school_accounts(id),
  ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES school_accounts(id),
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS transferred_by UUID REFERENCES school_accounts(id),
  ADD COLUMN IF NOT EXISTS transferred_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS transfer_reference TEXT;

ALTER TABLE payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_status_check;
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_status_check
  CHECK (status IN ('draft', 'pending_approval', 'approved', 'transferred'));

CREATE TABLE IF NOT EXISTS paye_policies (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  relief_fixed_kobo BIGINT NOT NULL,
  relief_percent INTEGER NOT NULL,
  months_per_year INTEGER NOT NULL DEFAULT 12,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT paye_policies_code_check CHECK (length(trim(code)) > 0),
  CONSTRAINT paye_policies_relief_fixed_check CHECK (relief_fixed_kobo >= 0),
  CONSTRAINT paye_policies_relief_pct_check CHECK (relief_percent >= 0 AND relief_percent <= 100),
  CONSTRAINT paye_policies_months_check CHECK (months_per_year = 12)
);
CREATE UNIQUE INDEX IF NOT EXISTS paye_policies_code_uidx ON paye_policies (lower(code));

CREATE TABLE IF NOT EXISTS paye_policy_bands (
  id UUID PRIMARY KEY,
  policy_id UUID NOT NULL REFERENCES paye_policies(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  min_annual_kobo BIGINT NOT NULL,
  max_annual_kobo BIGINT,
  rate_bp INTEGER NOT NULL,
  CONSTRAINT paye_band_seq_check CHECK (seq >= 1),
  CONSTRAINT paye_band_min_check CHECK (min_annual_kobo >= 0),
  CONSTRAINT paye_band_max_check CHECK (max_annual_kobo IS NULL OR max_annual_kobo > min_annual_kobo),
  CONSTRAINT paye_band_rate_check CHECK (rate_bp >= 0 AND rate_bp <= 10000)
);
CREATE UNIQUE INDEX IF NOT EXISTS paye_policy_bands_seq_uidx ON paye_policy_bands (policy_id, seq);

INSERT INTO paye_policies (id, code, name, relief_fixed_kobo, relief_percent, months_per_year, active)
SELECT
  '00000000-0000-4000-8000-0000000000ae',
  'myskolos.paye.ng.pit.monthly.v1',
  'Owner-approved Nigeria PIT monthly PAYE (CRA ₦200,000 + 20% of annual gross; statutory bands)',
  20000000,
  20,
  12,
  TRUE
WHERE NOT EXISTS (SELECT 1 FROM paye_policies WHERE code = 'myskolos.paye.ng.pit.monthly.v1');

INSERT INTO paye_policy_bands (id, policy_id, seq, min_annual_kobo, max_annual_kobo, rate_bp)
SELECT v.id, '00000000-0000-4000-8000-0000000000ae', v.seq, v.min_kobo, v.max_kobo, v.rate_bp
FROM (
  VALUES
    ('00000000-0000-4000-8000-0000000000b1'::uuid, 1, 0::bigint, 30000000::bigint, 700),
    ('00000000-0000-4000-8000-0000000000b2'::uuid, 2, 30000000::bigint, 60000000::bigint, 1100),
    ('00000000-0000-4000-8000-0000000000b3'::uuid, 3, 60000000::bigint, 110000000::bigint, 1500),
    ('00000000-0000-4000-8000-0000000000b4'::uuid, 4, 110000000::bigint, 160000000::bigint, 1900),
    ('00000000-0000-4000-8000-0000000000b5'::uuid, 5, 160000000::bigint, 320000000::bigint, 2100),
    ('00000000-0000-4000-8000-0000000000b6'::uuid, 6, 320000000::bigint, NULL::bigint, 2400)
) AS v(id, seq, min_kobo, max_kobo, rate_bp)
WHERE NOT EXISTS (
  SELECT 1 FROM paye_policy_bands b WHERE b.id = v.id
);
