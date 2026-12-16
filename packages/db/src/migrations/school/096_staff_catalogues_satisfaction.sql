-- Owner-approved EX-06 / EX-07: staff catalogues and satisfaction responses (Target A).

CREATE TABLE IF NOT EXISTS staff_departments (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT staff_departments_name_unique UNIQUE (name)
);

CREATE TABLE IF NOT EXISTS employment_types (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT employment_types_code_unique UNIQUE (code),
  CONSTRAINT employment_types_name_unique UNIQUE (name)
);

CREATE TABLE IF NOT EXISTS staff_groups (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT staff_groups_name_unique UNIQUE (name)
);

CREATE TABLE IF NOT EXISTS staff_group_members (
  staff_group_id UUID NOT NULL REFERENCES staff_groups(id) ON DELETE CASCADE,
  staff_profile_id UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (staff_group_id, staff_profile_id)
);

CREATE INDEX IF NOT EXISTS staff_group_members_staff_idx ON staff_group_members (staff_profile_id);

ALTER TABLE staff_profiles
  ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES staff_departments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS employment_type_id UUID REFERENCES employment_types(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS staff_satisfaction_surveys (
  id UUID PRIMARY KEY,
  title TEXT NOT NULL,
  opens_on DATE NOT NULL,
  closes_on DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT staff_satisfaction_surveys_status_check
    CHECK (status IN ('draft', 'open', 'closed')),
  CONSTRAINT staff_satisfaction_surveys_dates_check CHECK (closes_on >= opens_on)
);

CREATE TABLE IF NOT EXISTS staff_satisfaction_responses (
  id UUID PRIMARY KEY,
  survey_id UUID NOT NULL REFERENCES staff_satisfaction_surveys(id) ON DELETE CASCADE,
  staff_profile_id UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
  rating SMALLINT NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT staff_satisfaction_rating_check CHECK (rating >= 1 AND rating <= 5),
  CONSTRAINT staff_satisfaction_one_per_survey UNIQUE (survey_id, staff_profile_id)
);

CREATE INDEX IF NOT EXISTS staff_satisfaction_responses_survey_idx
  ON staff_satisfaction_responses (survey_id);