-- Grade Logbook (term CA/Exam), report-card comments, admin share grants,
-- class/term scheme overrides, and Result PIN batches for the Result Checker.

-- Admin override of component max/weight for a class+term (scheme is default).
CREATE TABLE IF NOT EXISTS gradebook_component_overrides (
  id UUID PRIMARY KEY,
  class_group_id UUID NOT NULL REFERENCES class_groups (id) ON DELETE RESTRICT,
  academic_term_id UUID NOT NULL REFERENCES academic_terms (id) ON DELETE RESTRICT,
  component_key TEXT NOT NULL,
  label TEXT,
  max_score NUMERIC(8, 2) NOT NULL,
  weight NUMERIC(8, 2) NOT NULL,
  sequence_no INT NOT NULL DEFAULT 1,
  updated_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT gradebook_override_max_check CHECK (max_score > 0 AND max_score <= 1000),
  CONSTRAINT gradebook_override_weight_check CHECK (weight >= 0 AND weight <= 100),
  CONSTRAINT gradebook_override_key_check CHECK (component_key ~ '^[a-z][a-z0-9_]*$')
);

CREATE UNIQUE INDEX IF NOT EXISTS gradebook_override_uidx
  ON gradebook_component_overrides (class_group_id, academic_term_id, component_key);

-- One sheet per class+term+subject offering (JSS/SSS), or combined class+term (KG/Primary).
CREATE TABLE IF NOT EXISTS gradebook_sheets (
  id UUID PRIMARY KEY,
  class_group_id UUID NOT NULL REFERENCES class_groups (id) ON DELETE RESTRICT,
  academic_term_id UUID NOT NULL REFERENCES academic_terms (id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years (id) ON DELETE RESTRICT,
  sheet_mode TEXT NOT NULL,
  class_subject_offering_id UUID REFERENCES class_subject_offerings (id) ON DELETE RESTRICT,
  subject_signed_off_at TIMESTAMPTZ,
  subject_signed_off_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  form_confirmed_at TIMESTAMPTZ,
  form_confirmed_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  locked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT gradebook_sheet_mode_check CHECK (sheet_mode IN ('subject', 'combined')),
  CONSTRAINT gradebook_sheet_offering_check CHECK (
    (sheet_mode = 'subject' AND class_subject_offering_id IS NOT NULL)
    OR (sheet_mode = 'combined' AND class_subject_offering_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS gradebook_sheets_subject_uidx
  ON gradebook_sheets (class_group_id, academic_term_id, class_subject_offering_id)
  WHERE sheet_mode = 'subject';

CREATE UNIQUE INDEX IF NOT EXISTS gradebook_sheets_combined_uidx
  ON gradebook_sheets (class_group_id, academic_term_id)
  WHERE sheet_mode = 'combined';

CREATE TABLE IF NOT EXISTS gradebook_marks (
  id UUID PRIMARY KEY,
  sheet_id UUID NOT NULL REFERENCES gradebook_sheets (id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE RESTRICT,
  class_subject_offering_id UUID NOT NULL REFERENCES class_subject_offerings (id) ON DELETE RESTRICT,
  component_key TEXT NOT NULL,
  score NUMERIC(8, 2),
  recorded_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT gradebook_mark_score_check CHECK (score IS NULL OR (score >= 0 AND score <= 1000)),
  CONSTRAINT gradebook_mark_key_check CHECK (component_key ~ '^[a-z][a-z0-9_]*$')
);

CREATE UNIQUE INDEX IF NOT EXISTS gradebook_marks_uidx
  ON gradebook_marks (sheet_id, student_id, class_subject_offering_id, component_key);

CREATE INDEX IF NOT EXISTS gradebook_marks_student_idx ON gradebook_marks (student_id);

CREATE TABLE IF NOT EXISTS gradebook_drafts (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES school_accounts (id) ON DELETE CASCADE,
  sheet_id UUID NOT NULL REFERENCES gradebook_sheets (id) ON DELETE CASCADE,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS gradebook_drafts_uidx
  ON gradebook_drafts (account_id, sheet_id);

CREATE TABLE IF NOT EXISTS gradebook_comments (
  id UUID PRIMARY KEY,
  sheet_id UUID NOT NULL REFERENCES gradebook_sheets (id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE RESTRICT,
  class_subject_offering_id UUID REFERENCES class_subject_offerings (id) ON DELETE RESTRICT,
  draft_text TEXT,
  accepted_text TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  drafted_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  accepted_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  accepted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT gradebook_comment_status_check CHECK (status IN ('draft', 'accepted'))
);

CREATE UNIQUE INDEX IF NOT EXISTS gradebook_comments_subject_uidx
  ON gradebook_comments (sheet_id, student_id, class_subject_offering_id)
  WHERE class_subject_offering_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS gradebook_comments_overall_uidx
  ON gradebook_comments (sheet_id, student_id)
  WHERE class_subject_offering_id IS NULL;

-- Admin-granted extra gradebook access (beyond form/subject assignment).
CREATE TABLE IF NOT EXISTS gradebook_access_grants (
  id UUID PRIMARY KEY,
  class_group_id UUID NOT NULL REFERENCES class_groups (id) ON DELETE RESTRICT,
  staff_profile_id UUID NOT NULL REFERENCES staff_profiles (id) ON DELETE RESTRICT,
  can_enter_marks BOOLEAN NOT NULL DEFAULT false,
  can_comment BOOLEAN NOT NULL DEFAULT true,
  can_sign_off BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'active',
  starts_on DATE NOT NULL,
  ends_on DATE,
  granted_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ,
  ended_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  CONSTRAINT gradebook_grant_status_check CHECK (status IN ('active', 'ended')),
  CONSTRAINT gradebook_grant_dates_check CHECK (ends_on IS NULL OR ends_on >= starts_on)
);

CREATE INDEX IF NOT EXISTS gradebook_grants_class_idx
  ON gradebook_access_grants (class_group_id)
  WHERE status = 'active';

CREATE TABLE IF NOT EXISTS gradebook_position_runs (
  id UUID PRIMARY KEY,
  class_group_id UUID NOT NULL REFERENCES class_groups (id) ON DELETE RESTRICT,
  academic_term_id UUID NOT NULL REFERENCES academic_terms (id) ON DELETE RESTRICT,
  scope TEXT NOT NULL,
  class_subject_offering_id UUID REFERENCES class_subject_offerings (id) ON DELETE RESTRICT,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  computed_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  CONSTRAINT gradebook_position_scope_check CHECK (scope IN ('subject', 'class'))
);

CREATE TABLE IF NOT EXISTS gradebook_positions (
  id UUID PRIMARY KEY,
  run_id UUID NOT NULL REFERENCES gradebook_position_runs (id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE RESTRICT,
  class_subject_offering_id UUID REFERENCES class_subject_offerings (id) ON DELETE RESTRICT,
  term_percent NUMERIC(8, 2) NOT NULL,
  position INT NOT NULL,
  CONSTRAINT gradebook_position_pos_check CHECK (position >= 1)
);

CREATE INDEX IF NOT EXISTS gradebook_positions_run_idx ON gradebook_positions (run_id);

CREATE TABLE IF NOT EXISTS report_cards (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE RESTRICT,
  class_group_id UUID NOT NULL REFERENCES class_groups (id) ON DELETE RESTRICT,
  academic_term_id UUID NOT NULL REFERENCES academic_terms (id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years (id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'draft',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  issued_at TIMESTAMPTZ,
  issued_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT report_cards_status_check CHECK (status IN ('draft', 'issued'))
);

CREATE UNIQUE INDEX IF NOT EXISTS report_cards_student_term_uidx
  ON report_cards (student_id, academic_term_id);

CREATE TABLE IF NOT EXISTS result_pin_batches (
  id UUID PRIMARY KEY,
  academic_term_id UUID NOT NULL REFERENCES academic_terms (id) ON DELETE RESTRICT,
  quantity INT NOT NULL,
  uses_per_pin INT NOT NULL,
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT result_pin_batch_qty_check CHECK (quantity >= 1 AND quantity <= 5000),
  CONSTRAINT result_pin_batch_uses_check CHECK (uses_per_pin >= 1 AND uses_per_pin <= 100)
);

CREATE TABLE IF NOT EXISTS result_pins (
  id UUID PRIMARY KEY,
  batch_id UUID NOT NULL REFERENCES result_pin_batches (id) ON DELETE RESTRICT,
  academic_term_id UUID NOT NULL REFERENCES academic_terms (id) ON DELETE RESTRICT,
  serial TEXT NOT NULL,
  pin_code TEXT NOT NULL,
  uses_remaining INT NOT NULL,
  uses_per_pin INT NOT NULL,
  bound_student_id UUID REFERENCES student_profiles (id) ON DELETE SET NULL,
  bound_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active',
  voided_at TIMESTAMPTZ,
  voided_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT result_pins_status_check CHECK (status IN ('active', 'voided', 'exhausted')),
  CONSTRAINT result_pins_uses_check CHECK (uses_remaining >= 0 AND uses_remaining <= uses_per_pin)
);

CREATE UNIQUE INDEX IF NOT EXISTS result_pins_serial_uidx ON result_pins (serial);
CREATE UNIQUE INDEX IF NOT EXISTS result_pins_code_uidx ON result_pins (pin_code);
CREATE INDEX IF NOT EXISTS result_pins_term_idx ON result_pins (academic_term_id, status);
