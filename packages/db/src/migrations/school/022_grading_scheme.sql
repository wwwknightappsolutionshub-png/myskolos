-- School-local grading scheme (component weights for term scores).
-- Engineering default seed: CA1 20 + CA2 20 + Exam 60 = 100.
-- Not an official WAEC/ministry grading policy; not yet consumed by REP-01 totals.

CREATE TABLE IF NOT EXISTS grading_schemes (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  is_current BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT grading_schemes_name_nonempty CHECK (length(trim(name)) > 0),
  CONSTRAINT grading_schemes_status_check CHECK (status IN ('draft', 'active', 'archived'))
);

CREATE UNIQUE INDEX IF NOT EXISTS grading_schemes_one_current_uidx
  ON grading_schemes (is_current)
  WHERE is_current = true;

CREATE TABLE IF NOT EXISTS grading_components (
  id UUID PRIMARY KEY,
  grading_scheme_id UUID NOT NULL REFERENCES grading_schemes(id) ON DELETE CASCADE,
  component_key TEXT NOT NULL,
  label TEXT NOT NULL,
  weight NUMERIC(5,2) NOT NULL,
  sequence_no INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT grading_components_key_nonempty CHECK (length(trim(component_key)) > 0),
  CONSTRAINT grading_components_label_nonempty CHECK (length(trim(label)) > 0),
  CONSTRAINT grading_components_weight_check CHECK (weight >= 0 AND weight <= 100),
  CONSTRAINT grading_components_sequence_check CHECK (sequence_no > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS grading_components_scheme_key_uidx
  ON grading_components (grading_scheme_id, lower(component_key));

CREATE UNIQUE INDEX IF NOT EXISTS grading_components_scheme_seq_uidx
  ON grading_components (grading_scheme_id, sequence_no);
