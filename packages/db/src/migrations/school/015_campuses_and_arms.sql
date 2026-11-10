-- SCH-01: campuses and class arms (sections/streams). School-local only.

CREATE TABLE IF NOT EXISTS campuses (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  address_line1 TEXT,
  city TEXT,
  state_region TEXT,
  country_code CHAR(2) NOT NULL DEFAULT 'NG',
  status TEXT NOT NULL DEFAULT 'active',
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT campuses_status_check CHECK (status IN ('active', 'inactive')),
  CONSTRAINT campuses_code_nonempty CHECK (length(trim(code)) > 0),
  CONSTRAINT campuses_name_nonempty CHECK (length(trim(name)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS campuses_code_uidx ON campuses (lower(code));
CREATE UNIQUE INDEX IF NOT EXISTS campuses_one_default_uidx
  ON campuses (is_default)
  WHERE is_default = true;

-- Deterministic default campus for existing and newly migrated school DBs.
INSERT INTO campuses (id, code, name, status, is_default)
SELECT
  '00000000-0000-4000-8000-000000000001'::uuid,
  'MAIN',
  COALESCE(
    (SELECT NULLIF(trim(display_name), '') FROM school_profile WHERE id = 1),
    'Main campus'
  ),
  'active',
  true
WHERE NOT EXISTS (SELECT 1 FROM campuses);

ALTER TABLE class_groups
  ADD COLUMN IF NOT EXISTS campus_id UUID REFERENCES campuses(id),
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';

UPDATE class_groups
SET campus_id = (SELECT id FROM campuses WHERE is_default = true LIMIT 1)
WHERE campus_id IS NULL;

ALTER TABLE class_groups
  ALTER COLUMN campus_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'class_groups_status_check'
  ) THEN
    ALTER TABLE class_groups
      ADD CONSTRAINT class_groups_status_check CHECK (status IN ('active', 'inactive'));
  END IF;
END $$;

DROP INDEX IF EXISTS class_groups_year_grade_name_uidx;
CREATE UNIQUE INDEX IF NOT EXISTS class_groups_campus_year_grade_name_uidx
  ON class_groups (campus_id, academic_year_id, grade_level_id, lower(name));

CREATE INDEX IF NOT EXISTS class_groups_campus_idx ON class_groups (campus_id);

CREATE TABLE IF NOT EXISTS class_arms (
  id UUID PRIMARY KEY,
  class_group_id UUID NOT NULL REFERENCES class_groups(id) ON DELETE RESTRICT,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  room TEXT,
  capacity INT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT class_arms_status_check CHECK (status IN ('active', 'inactive')),
  CONSTRAINT class_arms_code_nonempty CHECK (length(trim(code)) > 0),
  CONSTRAINT class_arms_name_nonempty CHECK (length(trim(name)) > 0),
  CONSTRAINT class_arms_capacity_check CHECK (capacity IS NULL OR capacity > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS class_arms_group_code_uidx
  ON class_arms (class_group_id, lower(code));

CREATE INDEX IF NOT EXISTS class_arms_group_idx ON class_arms (class_group_id);

ALTER TABLE student_enrolments
  ADD COLUMN IF NOT EXISTS class_arm_id UUID REFERENCES class_arms(id);

CREATE INDEX IF NOT EXISTS student_enrolments_arm_idx
  ON student_enrolments (class_arm_id)
  WHERE class_arm_id IS NOT NULL;
