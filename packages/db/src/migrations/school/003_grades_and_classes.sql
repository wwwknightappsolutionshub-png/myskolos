-- SCH-01: grade levels and class groups bound to academic years (tenant-local only).

ALTER TABLE academic_years
  ADD COLUMN IF NOT EXISTS is_current BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS academic_years_one_current_uidx
  ON academic_years (is_current)
  WHERE is_current = true;

CREATE TABLE IF NOT EXISTS grade_levels (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL,
  display_name TEXT NOT NULL,
  education_stage TEXT NOT NULL,
  sequence_no INT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT grade_levels_stage_check CHECK (
    education_stage IN ('KG', 'PRIMARY', 'JSS', 'SSS', 'OTHER')
  ),
  CONSTRAINT grade_levels_code_nonempty CHECK (length(trim(code)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS grade_levels_code_uidx ON grade_levels (lower(code));
CREATE UNIQUE INDEX IF NOT EXISTS grade_levels_sequence_uidx ON grade_levels (sequence_no);

CREATE TABLE IF NOT EXISTS class_groups (
  id UUID PRIMARY KEY,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id),
  grade_level_id UUID NOT NULL REFERENCES grade_levels(id),
  name TEXT NOT NULL,
  capacity INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT class_groups_name_nonempty CHECK (length(trim(name)) > 0),
  CONSTRAINT class_groups_capacity_check CHECK (capacity IS NULL OR capacity > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS class_groups_year_grade_name_uidx
  ON class_groups (academic_year_id, grade_level_id, lower(name));
