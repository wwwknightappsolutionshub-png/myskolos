-- ACA-02 Teaching Scheme library (owner-unblocked local 2026-10-30).
-- Staff paste/upload outlines; school_admin reviews. Not AI lesson planning,
-- version history trees, or official curriculum claims.

CREATE TABLE IF NOT EXISTS teaching_schemes (
  id UUID PRIMARY KEY,
  title TEXT NOT NULL,
  class_group_id UUID NOT NULL REFERENCES class_groups (id) ON DELETE RESTRICT,
  subject_id UUID NOT NULL REFERENCES subjects (id) ON DELETE RESTRICT,
  academic_year_id UUID REFERENCES academic_years (id) ON DELETE RESTRICT,
  source_kind TEXT NOT NULL,
  body_text TEXT,
  original_filename TEXT,
  detected_mime TEXT,
  byte_size INT,
  checksum_sha256 TEXT,
  storage_key TEXT,
  scan_status TEXT,
  scan_engine TEXT,
  scan_detail TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  review_note TEXT,
  reviewed_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at TIMESTAMPTZ,
  CONSTRAINT teaching_schemes_title_nonempty CHECK (length(trim(title)) > 0),
  CONSTRAINT teaching_schemes_source_check CHECK (source_kind IN ('paste', 'file')),
  CONSTRAINT teaching_schemes_status_check CHECK (
    status IN ('draft', 'submitted', 'approved', 'returned', 'archived')
  ),
  CONSTRAINT teaching_schemes_content_check CHECK (
    (source_kind = 'paste' AND body_text IS NOT NULL AND length(trim(body_text)) > 0)
    OR (source_kind = 'file' AND (
      (body_text IS NOT NULL AND length(trim(body_text)) > 0)
      OR (storage_key IS NOT NULL AND original_filename IS NOT NULL)
    ))
  )
);

CREATE INDEX IF NOT EXISTS teaching_schemes_created_idx
  ON teaching_schemes (created_at DESC);

CREATE INDEX IF NOT EXISTS teaching_schemes_status_idx
  ON teaching_schemes (status);

CREATE INDEX IF NOT EXISTS teaching_schemes_author_idx
  ON teaching_schemes (created_by);
