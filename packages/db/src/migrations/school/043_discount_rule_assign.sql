-- Assign-discount modal: duration (term / session / lifetime), waiver kind, named duration.
ALTER TABLE student_fee_discount_rules
  ADD COLUMN IF NOT EXISTS duration_kind TEXT,
  ADD COLUMN IF NOT EXISTS academic_year_id UUID REFERENCES academic_years(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS academic_term_id UUID REFERENCES academic_terms(id) ON DELETE RESTRICT;

ALTER TABLE student_fee_discount_rules DROP CONSTRAINT IF EXISTS discount_rule_kind_check;
ALTER TABLE student_fee_discount_rules ADD CONSTRAINT discount_rule_kind_check
  CHECK (kind IN ('fixed', 'percent', 'waiver'));

ALTER TABLE student_fee_discount_rules DROP CONSTRAINT IF EXISTS discount_rule_duration_check;
ALTER TABLE student_fee_discount_rules ADD CONSTRAINT discount_rule_duration_check
  CHECK (
    duration_kind IS NULL
    OR (
      duration_kind = 'term'
      AND academic_year_id IS NOT NULL
      AND academic_term_id IS NOT NULL
    )
    OR (
      duration_kind = 'session'
      AND academic_year_id IS NOT NULL
      AND academic_term_id IS NULL
    )
    OR (
      duration_kind = 'lifetime'
      AND academic_year_id IS NULL
      AND academic_term_id IS NULL
    )
  );
