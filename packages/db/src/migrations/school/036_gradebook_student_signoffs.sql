-- Per-student sign-off on a gradebook sheet (admin/teacher may sign individuals or the whole class).
CREATE TABLE IF NOT EXISTS gradebook_student_signoffs (
  id UUID PRIMARY KEY,
  sheet_id UUID NOT NULL REFERENCES gradebook_sheets (id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE RESTRICT,
  signed_off_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  signed_off_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE SET NULL,
  UNIQUE (sheet_id, student_id)
);

CREATE INDEX IF NOT EXISTS gradebook_student_signoffs_sheet_idx
  ON gradebook_student_signoffs (sheet_id);
