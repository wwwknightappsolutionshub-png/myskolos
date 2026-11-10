-- Subject-period attendance setting + marks, kept separate from the daily register.
-- Disabling hides the teacher UI; existing subject-period rows are retained.

ALTER TABLE performance_settings
  ADD COLUMN IF NOT EXISTS subject_period_attendance BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE performance_settings DROP CONSTRAINT IF EXISTS performance_settings_line_check;
UPDATE performance_settings
  SET attendance_line_percent = 50
  WHERE attendance_line_percent < 50;
ALTER TABLE performance_settings
  ADD CONSTRAINT performance_settings_line_check
  CHECK (attendance_line_percent >= 50 AND attendance_line_percent <= 100);

CREATE TABLE IF NOT EXISTS subject_attendance_sessions (
  id UUID PRIMARY KEY,
  class_subject_offering_id UUID NOT NULL REFERENCES class_subject_offerings(id) ON DELETE RESTRICT,
  class_group_id UUID NOT NULL REFERENCES class_groups(id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  session_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT subject_attendance_sessions_unique UNIQUE (class_subject_offering_id, session_date)
);

CREATE INDEX IF NOT EXISTS subject_attendance_sessions_class_idx
  ON subject_attendance_sessions (class_group_id, session_date);

CREATE TABLE IF NOT EXISTS subject_attendance_records (
  id UUID PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES subject_attendance_sessions(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  enrolment_id UUID NOT NULL REFERENCES student_enrolments(id) ON DELETE RESTRICT,
  status TEXT NOT NULL,
  recorded_by UUID REFERENCES school_accounts(id),
  previous_status TEXT,
  corrected_by UUID REFERENCES school_accounts(id),
  corrected_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT subject_attendance_status_check CHECK (status IN ('present', 'absent', 'late', 'excused')),
  CONSTRAINT subject_attendance_previous_status_check CHECK (
    previous_status IS NULL OR previous_status IN ('present', 'absent', 'late', 'excused')
  ),
  CONSTRAINT subject_attendance_records_uidx UNIQUE (session_id, student_id)
);

CREATE INDEX IF NOT EXISTS subject_attendance_records_student_idx
  ON subject_attendance_records (student_id);
