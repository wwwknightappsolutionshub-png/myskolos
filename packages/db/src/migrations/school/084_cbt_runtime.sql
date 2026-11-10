-- L4 local CBT runtime (CBT-01). Reuses final exam_papers / question_archive MCQs.
-- School-local only. Not a live exam board, AI, PIN catalogue, or gradebook write-back.

CREATE TABLE IF NOT EXISTS cbt_exams (
  id UUID PRIMARY KEY,
  exam_paper_id UUID NOT NULL REFERENCES exam_papers (id) ON DELETE RESTRICT,
  class_group_id UUID NOT NULL REFERENCES class_groups (id) ON DELETE RESTRICT,
  academic_year_id UUID REFERENCES academic_years (id) ON DELETE RESTRICT,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  duration_minutes INT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  CONSTRAINT cbt_exams_window_check CHECK (ends_at > starts_at),
  CONSTRAINT cbt_exams_duration_check CHECK (duration_minutes BETWEEN 5 AND 600),
  CONSTRAINT cbt_exams_status_check CHECK (status IN ('draft', 'published', 'closed'))
);

CREATE INDEX IF NOT EXISTS cbt_exams_class_idx ON cbt_exams (class_group_id, status);
CREATE INDEX IF NOT EXISTS cbt_exams_paper_idx ON cbt_exams (exam_paper_id);
CREATE INDEX IF NOT EXISTS cbt_exams_window_idx ON cbt_exams (starts_at, ends_at);

CREATE TABLE IF NOT EXISTS cbt_attempts (
  id UUID PRIMARY KEY,
  exam_id UUID NOT NULL REFERENCES cbt_exams (id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE RESTRICT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deadline_at TIMESTAMPTZ NOT NULL,
  submitted_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'in_progress',
  score NUMERIC(8,2),
  max_score NUMERIC(8,2),
  CONSTRAINT cbt_attempts_status_check CHECK (status IN ('in_progress', 'submitted', 'expired')),
  CONSTRAINT cbt_attempts_one_student UNIQUE (exam_id, student_id)
);

CREATE INDEX IF NOT EXISTS cbt_attempts_exam_idx ON cbt_attempts (exam_id, status);
CREATE INDEX IF NOT EXISTS cbt_attempts_student_idx ON cbt_attempts (student_id);

CREATE TABLE IF NOT EXISTS cbt_answers (
  attempt_id UUID NOT NULL REFERENCES cbt_attempts (id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES question_archive_items (id) ON DELETE RESTRICT,
  selected_option CHAR(1) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (attempt_id, question_id),
  CONSTRAINT cbt_answers_option_check CHECK (selected_option IN ('A', 'B', 'C', 'D'))
);

CREATE TABLE IF NOT EXISTS cbt_events (
  id UUID PRIMARY KEY,
  attempt_id UUID NOT NULL REFERENCES cbt_attempts (id) ON DELETE CASCADE,
  actor_account_id UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cbt_events_type_check CHECK (
    event_type IN ('start', 'resume', 'save', 'submit', 'expire')
  )
);

CREATE INDEX IF NOT EXISTS cbt_events_attempt_idx ON cbt_events (attempt_id, created_at);
