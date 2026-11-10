-- ASM-01 assessments and score entry (tenant-local).
-- Engineering defaults (not an official Nigerian grading or exam-board policy):
--   * types: classwork, test, exam, other
--   * lifecycle: draft → open → closed (closed cannot reopen)
--   * weight is stored metadata only; term totals / report cards are out of this slice
--   * missing scores are absence of a numeric value, never coerced to zero
-- Historical rows use ON DELETE RESTRICT.

CREATE TABLE IF NOT EXISTS assessment_definitions (
  id UUID PRIMARY KEY,
  class_subject_offering_id UUID NOT NULL REFERENCES class_subject_offerings(id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  academic_term_id UUID NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  assessment_type TEXT NOT NULL,
  max_score NUMERIC(8,2) NOT NULL,
  weight NUMERIC(5,2),
  status TEXT NOT NULL DEFAULT 'draft',
  due_on DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT assessment_title_nonempty CHECK (length(trim(title)) > 0),
  CONSTRAINT assessment_type_check CHECK (assessment_type IN ('classwork', 'test', 'exam', 'other')),
  CONSTRAINT assessment_status_check CHECK (status IN ('draft', 'open', 'closed')),
  CONSTRAINT assessment_max_score_check CHECK (max_score > 0),
  CONSTRAINT assessment_weight_check CHECK (weight IS NULL OR (weight >= 0 AND weight <= 100))
);

CREATE UNIQUE INDEX IF NOT EXISTS assessment_offering_term_title_uidx
  ON assessment_definitions (class_subject_offering_id, academic_term_id, lower(title));
CREATE INDEX IF NOT EXISTS assessment_term_idx ON assessment_definitions (academic_term_id);
CREATE INDEX IF NOT EXISTS assessment_offering_idx ON assessment_definitions (class_subject_offering_id);

CREATE TABLE IF NOT EXISTS assessment_scores (
  id UUID PRIMARY KEY,
  assessment_id UUID NOT NULL REFERENCES assessment_definitions(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  enrolment_id UUID NOT NULL REFERENCES student_enrolments(id) ON DELETE RESTRICT,
  score NUMERIC(8,2) NOT NULL,
  recorded_by UUID REFERENCES school_accounts(id),
  previous_score NUMERIC(8,2),
  corrected_by UUID REFERENCES school_accounts(id),
  corrected_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT assessment_score_nonnegative CHECK (score >= 0),
  CONSTRAINT assessment_previous_score_check CHECK (previous_score IS NULL OR previous_score >= 0),
  CONSTRAINT assessment_scores_unique UNIQUE (assessment_id, student_id)
);

CREATE INDEX IF NOT EXISTS assessment_scores_student_idx ON assessment_scores (student_id);
CREATE INDEX IF NOT EXISTS assessment_scores_enrolment_idx ON assessment_scores (enrolment_id);
