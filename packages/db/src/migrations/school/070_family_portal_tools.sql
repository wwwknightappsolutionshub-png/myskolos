-- Family-portal tools (owner scope change 2026-11-04, Target A).
-- Pickup list, homework board, library loans.
-- Documents for home: share_with_families (fail-closed download).
-- Does not add Paystack, live GPS, AI, or public self-registration.

ALTER TABLE school_documents
  ADD COLUMN IF NOT EXISTS share_with_families BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS student_pickup_people (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT,
  relationship TEXT NOT NULL,
  allowed BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT student_pickup_people_name_len CHECK (char_length(full_name) BETWEEN 2 AND 120),
  CONSTRAINT student_pickup_people_rel_len CHECK (char_length(relationship) BETWEEN 2 AND 40)
);

CREATE INDEX IF NOT EXISTS student_pickup_people_student_idx
  ON student_pickup_people (student_id, created_at);

CREATE TABLE IF NOT EXISTS homework_tasks (
  id UUID PRIMARY KEY,
  class_group_id UUID NOT NULL REFERENCES class_groups(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  due_on DATE NOT NULL,
  published_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT homework_tasks_title_len CHECK (char_length(title) BETWEEN 2 AND 160),
  CONSTRAINT homework_tasks_body_len CHECK (char_length(body) <= 4000)
);

CREATE INDEX IF NOT EXISTS homework_tasks_class_idx
  ON homework_tasks (class_group_id, due_on DESC);

CREATE TABLE IF NOT EXISTS homework_submissions (
  id UUID PRIMARY KEY,
  task_id UUID NOT NULL REFERENCES homework_tasks(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT homework_submissions_status CHECK (status IN ('missing', 'submitted')),
  CONSTRAINT homework_submissions_unique UNIQUE (task_id, student_id)
);

CREATE TABLE IF NOT EXISTS library_titles (
  id UUID PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT library_titles_title_len CHECK (char_length(title) BETWEEN 1 AND 200)
);

CREATE TABLE IF NOT EXISTS library_copies (
  id UUID PRIMARY KEY,
  title_id UUID NOT NULL REFERENCES library_titles(id) ON DELETE CASCADE,
  accession TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT library_copies_accession_unique UNIQUE (accession)
);

CREATE TABLE IF NOT EXISTS library_loans (
  id UUID PRIMARY KEY,
  copy_id UUID NOT NULL REFERENCES library_copies(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  borrowed_on DATE NOT NULL,
  due_on DATE NOT NULL,
  returned_on DATE,
  fine_kobo INTEGER NOT NULL DEFAULT 0,
  created_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT library_loans_dates CHECK (due_on >= borrowed_on),
  CONSTRAINT library_loans_fine CHECK (fine_kobo >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS library_loans_open_copy_idx
  ON library_loans (copy_id) WHERE returned_on IS NULL;

CREATE INDEX IF NOT EXISTS library_loans_student_idx
  ON library_loans (student_id, borrowed_on DESC);
