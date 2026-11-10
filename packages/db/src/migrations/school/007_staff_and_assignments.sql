-- Minimal school-local staff + form-teacher / teaching assignments.
-- Not HR-01 payroll/contracts. Not timetable or curriculum mapping.
-- Engineering defaults (not owner-approved education policy):
--   * at most one active form teacher per class
--   * at most one active teacher per class-subject offering
--   * subject teaching does not grant daily-register access
-- Historical rows use ON DELETE RESTRICT.

ALTER TABLE identifier_sequences DROP CONSTRAINT IF EXISTS identifier_sequences_kind_check;
ALTER TABLE identifier_sequences
  ADD CONSTRAINT identifier_sequences_kind_check
  CHECK (kind IN ('application', 'student', 'staff'));

CREATE TABLE IF NOT EXISTS staff_profiles (
  id UUID PRIMARY KEY,
  account_id UUID UNIQUE REFERENCES school_accounts(id) ON DELETE RESTRICT,
  staff_number TEXT NOT NULL,
  given_name TEXT NOT NULL,
  family_name TEXT NOT NULL,
  employment_status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT staff_profiles_number_nonempty CHECK (length(trim(staff_number)) > 0),
  CONSTRAINT staff_profiles_name_nonempty CHECK (
    length(trim(given_name)) > 0 AND length(trim(family_name)) > 0
  ),
  CONSTRAINT staff_profiles_status_check CHECK (
    employment_status IN ('active', 'inactive', 'suspended')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS staff_profiles_number_uidx
  ON staff_profiles (lower(staff_number));

CREATE TABLE IF NOT EXISTS form_teacher_assignments (
  id UUID PRIMARY KEY,
  staff_profile_id UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE RESTRICT,
  class_group_id UUID NOT NULL REFERENCES class_groups(id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  starts_on DATE NOT NULL,
  ends_on DATE,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  ended_by UUID REFERENCES school_accounts(id),
  ended_at TIMESTAMPTZ,
  CONSTRAINT form_teacher_status_check CHECK (status IN ('active', 'ended')),
  CONSTRAINT form_teacher_dates_check CHECK (ends_on IS NULL OR ends_on >= starts_on)
);

CREATE UNIQUE INDEX IF NOT EXISTS form_teacher_one_active_class_uidx
  ON form_teacher_assignments (class_group_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS form_teacher_staff_idx ON form_teacher_assignments (staff_profile_id);
CREATE INDEX IF NOT EXISTS form_teacher_year_idx ON form_teacher_assignments (academic_year_id);

CREATE TABLE IF NOT EXISTS teaching_assignments (
  id UUID PRIMARY KEY,
  staff_profile_id UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE RESTRICT,
  class_subject_offering_id UUID NOT NULL REFERENCES class_subject_offerings(id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  starts_on DATE NOT NULL,
  ends_on DATE,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  ended_by UUID REFERENCES school_accounts(id),
  ended_at TIMESTAMPTZ,
  CONSTRAINT teaching_status_check CHECK (status IN ('active', 'ended')),
  CONSTRAINT teaching_dates_check CHECK (ends_on IS NULL OR ends_on >= starts_on)
);

CREATE UNIQUE INDEX IF NOT EXISTS teaching_one_active_offering_uidx
  ON teaching_assignments (class_subject_offering_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS teaching_staff_idx ON teaching_assignments (staff_profile_id);

CREATE TABLE IF NOT EXISTS school_audit_events (
  id UUID PRIMARY KEY,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_account_id UUID REFERENCES school_accounts(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  summary TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS school_audit_events_entity_idx
  ON school_audit_events (entity_type, entity_id, occurred_at DESC);
