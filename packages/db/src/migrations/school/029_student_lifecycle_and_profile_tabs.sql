-- STD-01 lifecycle: graduated status, withdraw/promote/graduate audit,
-- life goals, previous teachers, health + behaviour tabs, bursar/accounts roles.

INSERT INTO roles (id, description) VALUES
  ('bursar', 'Bursary / fee office staff'),
  ('accounts', 'Accounts office staff')
ON CONFLICT DO NOTHING;

ALTER TABLE student_profiles DROP CONSTRAINT IF EXISTS student_status_check;
ALTER TABLE student_profiles
  ADD CONSTRAINT student_status_check
  CHECK (status IN ('active', 'withdrawn', 'inactive', 'graduated'));

ALTER TABLE student_profiles
  ADD COLUMN IF NOT EXISTS withdrawal_on DATE,
  ADD COLUMN IF NOT EXISTS withdrawal_reason TEXT,
  ADD COLUMN IF NOT EXISTS graduated_on DATE,
  ADD COLUMN IF NOT EXISTS graduation_notes TEXT;

CREATE TABLE IF NOT EXISTS student_lifecycle_events (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  event_on DATE NOT NULL,
  notes TEXT,
  from_class_group_id UUID REFERENCES class_groups (id) ON DELETE SET NULL,
  to_class_group_id UUID REFERENCES class_groups (id) ON DELETE SET NULL,
  from_staff_profile_id UUID REFERENCES staff_profiles (id) ON DELETE SET NULL,
  to_staff_profile_id UUID REFERENCES staff_profiles (id) ON DELETE SET NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT student_lifecycle_event_type_check CHECK (
    event_type IN ('withdraw', 'graduate', 'promote')
  )
);

CREATE INDEX IF NOT EXISTS student_lifecycle_events_student_idx
  ON student_lifecycle_events (student_id, created_at DESC);

CREATE TABLE IF NOT EXISTS student_life_goals (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  detail TEXT,
  target_on DATE,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT student_life_goals_title_nonempty CHECK (length(trim(title)) > 0),
  CONSTRAINT student_life_goals_status_check CHECK (status IN ('active', 'achieved', 'archived'))
);

CREATE INDEX IF NOT EXISTS student_life_goals_student_idx
  ON student_life_goals (student_id, created_at DESC);

CREATE TABLE IF NOT EXISTS student_previous_teachers (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE CASCADE,
  staff_profile_id UUID REFERENCES staff_profiles (id) ON DELETE SET NULL,
  staff_display_name TEXT NOT NULL,
  class_group_id UUID REFERENCES class_groups (id) ON DELETE SET NULL,
  class_name TEXT NOT NULL,
  academic_year_id UUID REFERENCES academic_years (id) ON DELETE SET NULL,
  academic_year_name TEXT,
  started_on DATE,
  ended_on DATE NOT NULL,
  reason TEXT NOT NULL DEFAULT 'promote',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT student_previous_teachers_name_nonempty CHECK (length(trim(staff_display_name)) > 0),
  CONSTRAINT student_previous_teachers_class_nonempty CHECK (length(trim(class_name)) > 0)
);

CREATE INDEX IF NOT EXISTS student_previous_teachers_student_idx
  ON student_previous_teachers (student_id, ended_on DESC);

CREATE TABLE IF NOT EXISTS student_health_records (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE CASCADE,
  record_on DATE NOT NULL,
  summary TEXT NOT NULL,
  teacher_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT student_health_records_summary_nonempty CHECK (length(trim(summary)) > 0)
);

CREATE INDEX IF NOT EXISTS student_health_records_student_idx
  ON student_health_records (student_id, record_on DESC);

CREATE TABLE IF NOT EXISTS student_vaccinations (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE CASCADE,
  vaccine_name TEXT NOT NULL,
  given_on DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT student_vaccinations_name_nonempty CHECK (length(trim(vaccine_name)) > 0)
);

CREATE INDEX IF NOT EXISTS student_vaccinations_student_idx
  ON student_vaccinations (student_id, given_on DESC);

CREATE TABLE IF NOT EXISTS student_sickbay_visits (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE CASCADE,
  visited_on DATE NOT NULL,
  reason TEXT NOT NULL,
  outcome TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT student_sickbay_visits_reason_nonempty CHECK (length(trim(reason)) > 0)
);

CREATE INDEX IF NOT EXISTS student_sickbay_visits_student_idx
  ON student_sickbay_visits (student_id, visited_on DESC);

CREATE TABLE IF NOT EXISTS student_behaviour_records (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  happened_on DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT student_behaviour_kind_check CHECK (kind IN ('commendation', 'concern')),
  CONSTRAINT student_behaviour_body_nonempty CHECK (length(trim(body)) > 0)
);

CREATE INDEX IF NOT EXISTS student_behaviour_records_student_idx
  ON student_behaviour_records (student_id, happened_on DESC);

CREATE TABLE IF NOT EXISTS student_discipline_actions (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE CASCADE,
  action_type TEXT NOT NULL,
  reason_staff_only TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'proposed',
  proposed_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  decided_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  starts_on DATE,
  ends_on DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT student_discipline_action_type_check CHECK (
    action_type IN ('warning', 'detention', 'suspension', 'exclusion')
  ),
  CONSTRAINT student_discipline_status_check CHECK (
    status IN ('proposed', 'approved', 'rejected')
  ),
  CONSTRAINT student_discipline_reason_nonempty CHECK (length(trim(reason_staff_only)) > 0)
);

CREATE INDEX IF NOT EXISTS student_discipline_actions_student_idx
  ON student_discipline_actions (student_id, created_at DESC);
