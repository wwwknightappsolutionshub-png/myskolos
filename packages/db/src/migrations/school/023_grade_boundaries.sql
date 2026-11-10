-- School-local grade boundaries (letter bands for total scores 0–100).
-- Engineering default seed: common WAEC nine-point presentation (A1–F9).
-- Not an official WAEC/ministry claim; not yet consumed by REP-01 letter grades.

CREATE TABLE IF NOT EXISTS grade_boundary_sets (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  is_current BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT grade_boundary_sets_name_nonempty CHECK (length(trim(name)) > 0),
  CONSTRAINT grade_boundary_sets_status_check CHECK (status IN ('draft', 'active', 'archived'))
);

CREATE UNIQUE INDEX IF NOT EXISTS grade_boundary_sets_one_current_uidx
  ON grade_boundary_sets (is_current)
  WHERE is_current = true;

CREATE TABLE IF NOT EXISTS grade_bands (
  id UUID PRIMARY KEY,
  grade_boundary_set_id UUID NOT NULL REFERENCES grade_boundary_sets(id) ON DELETE CASCADE,
  grade_label TEXT NOT NULL,
  min_score INT NOT NULL,
  max_score INT NOT NULL,
  remark TEXT NOT NULL DEFAULT '',
  sequence_no INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT grade_bands_label_nonempty CHECK (length(trim(grade_label)) > 0),
  CONSTRAINT grade_bands_score_range CHECK (
    min_score >= 0 AND max_score <= 100 AND min_score <= max_score
  ),
  CONSTRAINT grade_bands_sequence_check CHECK (sequence_no > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS grade_bands_set_label_uidx
  ON grade_bands (grade_boundary_set_id, lower(grade_label));

CREATE UNIQUE INDEX IF NOT EXISTS grade_bands_set_seq_uidx
  ON grade_bands (grade_boundary_set_id, sequence_no);
