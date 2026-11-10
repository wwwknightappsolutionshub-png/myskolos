-- REP-01 term result snapshots (tenant-local).
-- Calculation policy myskolos.snapshot.v1 is an unapproved engineering default:
-- it freezes assessment-level scores (missing remains distinct from zero) and
-- does not compute weighted totals, official grade bands, or WAEC/ministry labels.
-- ASM-01 assessment.weight is not used. Historical rows use ON DELETE RESTRICT.

CREATE TABLE IF NOT EXISTS result_snapshots (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  enrolment_id UUID NOT NULL REFERENCES student_enrolments(id) ON DELETE RESTRICT,
  class_group_id UUID NOT NULL REFERENCES class_groups(id) ON DELETE RESTRICT,
  class_subject_offering_id UUID NOT NULL REFERENCES class_subject_offerings(id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  academic_term_id UUID NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,
  version_no INTEGER NOT NULL,
  status TEXT NOT NULL,
  policy_id TEXT NOT NULL,
  completeness TEXT NOT NULL,
  missing_count INTEGER NOT NULL,
  entered_count INTEGER NOT NULL,
  assessment_count INTEGER NOT NULL,
  term_total NUMERIC(10,2),
  grade_label TEXT,
  payload JSONB NOT NULL,
  generated_by UUID REFERENCES school_accounts(id),
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finalized_by UUID REFERENCES school_accounts(id),
  finalized_at TIMESTAMPTZ,
  published_by UUID REFERENCES school_accounts(id),
  published_at TIMESTAMPTZ,
  supersedes_id UUID REFERENCES result_snapshots(id) ON DELETE RESTRICT,
  superseded_by UUID REFERENCES result_snapshots(id) ON DELETE RESTRICT,
  supersede_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT result_version_positive CHECK (version_no >= 1),
  CONSTRAINT result_status_check CHECK (status IN ('draft', 'finalized', 'published', 'superseded')),
  CONSTRAINT result_completeness_check CHECK (completeness IN ('complete', 'incomplete')),
  CONSTRAINT result_counts_check CHECK (
    missing_count >= 0 AND entered_count >= 0 AND assessment_count >= 0
    AND missing_count + entered_count = assessment_count
  ),
  CONSTRAINT result_snapshots_unique_version UNIQUE (
    student_id, class_subject_offering_id, academic_term_id, version_no
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS result_one_draft_uidx
  ON result_snapshots (student_id, class_subject_offering_id, academic_term_id)
  WHERE status = 'draft';
CREATE UNIQUE INDEX IF NOT EXISTS result_one_published_uidx
  ON result_snapshots (student_id, class_subject_offering_id, academic_term_id)
  WHERE status = 'published';
CREATE INDEX IF NOT EXISTS result_offering_term_idx
  ON result_snapshots (class_subject_offering_id, academic_term_id, status);
CREATE INDEX IF NOT EXISTS result_student_term_idx
  ON result_snapshots (student_id, academic_term_id);

CREATE OR REPLACE FUNCTION result_snapshots_protect_payload()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'result snapshots cannot be deleted'
      USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status <> 'draft' AND NEW.payload IS DISTINCT FROM OLD.payload THEN
    RAISE EXCEPTION 'result snapshot payload is immutable after draft'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS result_snapshots_protect_payload_trg ON result_snapshots;
CREATE TRIGGER result_snapshots_protect_payload_trg
  BEFORE UPDATE OR DELETE ON result_snapshots
  FOR EACH ROW
  EXECUTE PROCEDURE result_snapshots_protect_payload();
