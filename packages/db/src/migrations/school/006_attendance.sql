-- ATT-01 daily class registers (tenant-local).
-- Statuses present/absent/late/excused are an engineering default, not an official
-- Nigerian education-board attendance code list.
-- No form_teacher_assignments in this migration: admin-only register writes until
-- teaching-assignment scope is implemented.
-- Historical rows use ON DELETE RESTRICT so deactivating students/classes cannot
-- cascade-delete attendance.

CREATE TABLE IF NOT EXISTS attendance_sessions (
  id UUID PRIMARY KEY,
  class_group_id UUID NOT NULL REFERENCES class_groups(id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  session_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT attendance_sessions_date_unique UNIQUE (class_group_id, session_date)
);

CREATE INDEX IF NOT EXISTS attendance_sessions_year_idx ON attendance_sessions (academic_year_id);

CREATE TABLE IF NOT EXISTS attendance_records (
  id UUID PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES attendance_sessions(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  enrolment_id UUID NOT NULL REFERENCES student_enrolments(id) ON DELETE RESTRICT,
  status TEXT NOT NULL,
  recorded_by UUID REFERENCES school_accounts(id),
  previous_status TEXT,
  corrected_by UUID REFERENCES school_accounts(id),
  corrected_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT attendance_status_check CHECK (status IN ('present', 'absent', 'late', 'excused')),
  CONSTRAINT attendance_previous_status_check CHECK (
    previous_status IS NULL OR previous_status IN ('present', 'absent', 'late', 'excused')
  ),
  CONSTRAINT attendance_records_session_student_uidx UNIQUE (session_id, student_id)
);

CREATE INDEX IF NOT EXISTS attendance_records_student_idx ON attendance_records (student_id);
CREATE INDEX IF NOT EXISTS attendance_records_enrolment_idx ON attendance_records (enrolment_id);
