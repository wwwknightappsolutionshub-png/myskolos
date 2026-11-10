-- ASM-02 / ACA-02 local authoring slices (owner-unblocked 2026-10-30).
-- Questions Archive (MCQ), Exam papers outline, Trainers Guide (lesson outlines).
-- Not AI generation, CBT delivery, or full version trees.

CREATE TABLE IF NOT EXISTS question_archive_items (
  id UUID PRIMARY KEY,
  class_group_id UUID NOT NULL REFERENCES class_groups (id) ON DELETE RESTRICT,
  subject_id UUID NOT NULL REFERENCES subjects (id) ON DELETE RESTRICT,
  topic TEXT NOT NULL,
  stem TEXT NOT NULL,
  option_a TEXT NOT NULL,
  option_b TEXT NOT NULL,
  option_c TEXT NOT NULL,
  option_d TEXT NOT NULL,
  correct_option CHAR(1) NOT NULL,
  difficulty TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'draft',
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  approved_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT question_archive_topic_nonempty CHECK (length(trim(topic)) > 0),
  CONSTRAINT question_archive_stem_nonempty CHECK (length(trim(stem)) > 0),
  CONSTRAINT question_archive_correct_check CHECK (correct_option IN ('A', 'B', 'C', 'D')),
  CONSTRAINT question_archive_difficulty_check CHECK (difficulty IN ('easy', 'medium', 'hard')),
  CONSTRAINT question_archive_status_check CHECK (status IN ('draft', 'approved', 'retired'))
);

CREATE INDEX IF NOT EXISTS question_archive_class_subject_idx
  ON question_archive_items (class_group_id, subject_id, status);

CREATE INDEX IF NOT EXISTS question_archive_created_idx
  ON question_archive_items (created_at DESC);

CREATE TABLE IF NOT EXISTS exam_papers (
  id UUID PRIMARY KEY,
  class_group_id UUID NOT NULL REFERENCES class_groups (id) ON DELETE RESTRICT,
  subject_id UUID NOT NULL REFERENCES subjects (id) ON DELETE RESTRICT,
  academic_year_id UUID REFERENCES academic_years (id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  time_allowed_minutes INT NOT NULL DEFAULT 90,
  version_count SMALLINT NOT NULL DEFAULT 1,
  gradebook_column_key TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finalized_at TIMESTAMPTZ,
  CONSTRAINT exam_papers_title_nonempty CHECK (length(trim(title)) > 0),
  CONSTRAINT exam_papers_time_check CHECK (time_allowed_minutes BETWEEN 5 AND 600),
  CONSTRAINT exam_papers_versions_check CHECK (version_count BETWEEN 1 AND 4),
  CONSTRAINT exam_papers_status_check CHECK (status IN ('draft', 'final', 'archived'))
);

CREATE INDEX IF NOT EXISTS exam_papers_created_idx ON exam_papers (created_at DESC);

CREATE TABLE IF NOT EXISTS exam_paper_questions (
  id UUID PRIMARY KEY,
  exam_paper_id UUID NOT NULL REFERENCES exam_papers (id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES question_archive_items (id) ON DELETE RESTRICT,
  sort_order INT NOT NULL,
  marks NUMERIC(6,2) NOT NULL DEFAULT 1,
  CONSTRAINT exam_paper_questions_marks_check CHECK (marks > 0),
  CONSTRAINT exam_paper_questions_sort_check CHECK (sort_order > 0),
  CONSTRAINT exam_paper_questions_unique UNIQUE (exam_paper_id, question_id),
  CONSTRAINT exam_paper_questions_sort_unique UNIQUE (exam_paper_id, sort_order)
);

CREATE INDEX IF NOT EXISTS exam_paper_questions_paper_idx
  ON exam_paper_questions (exam_paper_id, sort_order);

CREATE TABLE IF NOT EXISTS trainers_guides (
  id UUID PRIMARY KEY,
  class_group_id UUID NOT NULL REFERENCES class_groups (id) ON DELETE RESTRICT,
  subject_id UUID NOT NULL REFERENCES subjects (id) ON DELETE RESTRICT,
  topic TEXT NOT NULL,
  objectives TEXT,
  duration_minutes INT NOT NULL DEFAULT 40,
  body_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT trainers_guides_topic_nonempty CHECK (length(trim(topic)) > 0),
  CONSTRAINT trainers_guides_body_nonempty CHECK (length(trim(body_text)) > 0),
  CONSTRAINT trainers_guides_duration_check CHECK (duration_minutes BETWEEN 5 AND 300),
  CONSTRAINT trainers_guides_status_check CHECK (status IN ('draft', 'ready', 'archived'))
);

CREATE INDEX IF NOT EXISTS trainers_guides_created_idx
  ON trainers_guides (created_at DESC);
