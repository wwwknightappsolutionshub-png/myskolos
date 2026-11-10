-- Wave 2 learning: timetable subject/teacher/room, document templates, transcripts, result comments.
-- Clash detection is application-enforced (same weekday + bell period).
-- Not AI, CBT, GPS, or official WAEC/ministry formulas.

CREATE TABLE IF NOT EXISTS teaching_rooms (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  capacity INT,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  CONSTRAINT teaching_rooms_name_nonempty CHECK (length(trim(name)) > 0),
  CONSTRAINT teaching_rooms_code_nonempty CHECK (length(trim(code)) > 0),
  CONSTRAINT teaching_rooms_capacity_check CHECK (capacity IS NULL OR capacity > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS teaching_rooms_code_uidx
  ON teaching_rooms (lower(trim(code)));

ALTER TABLE class_timetable_slots
  ADD COLUMN IF NOT EXISTS subject_id UUID REFERENCES subjects (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS staff_profile_id UUID REFERENCES staff_profiles (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS room_id UUID REFERENCES teaching_rooms (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS class_timetable_slots_teacher_idx
  ON class_timetable_slots (staff_profile_id, weekday, bell_period_id)
  WHERE staff_profile_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS class_timetable_slots_room_idx
  ON class_timetable_slots (room_id, weekday, bell_period_id)
  WHERE room_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS document_templates (
  id UUID PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  header_text TEXT NOT NULL DEFAULT '',
  body_text TEXT NOT NULL DEFAULT '',
  footer_text TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT document_templates_kind_check CHECK (kind IN ('letterhead', 'report_card', 'transcript')),
  CONSTRAINT document_templates_name_nonempty CHECK (length(trim(name)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS document_templates_active_kind_uidx
  ON document_templates (kind)
  WHERE is_active;

CREATE TABLE IF NOT EXISTS student_transcripts (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years (id) ON DELETE RESTRICT,
  template_id UUID REFERENCES document_templates (id) ON DELETE SET NULL,
  version_no INT NOT NULL,
  comment_text TEXT,
  payload JSONB NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  issued_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  CONSTRAINT student_transcripts_version_check CHECK (version_no > 0),
  CONSTRAINT student_transcripts_unique UNIQUE (student_id, academic_year_id, version_no)
);

CREATE INDEX IF NOT EXISTS student_transcripts_student_idx
  ON student_transcripts (student_id, academic_year_id);

ALTER TABLE result_snapshots
  ADD COLUMN IF NOT EXISTS comment_text TEXT;
