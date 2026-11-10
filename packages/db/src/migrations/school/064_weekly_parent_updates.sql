ALTER TABLE school_control_settings
  ADD COLUMN IF NOT EXISTS weekly_updates_enabled BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS weekly_parent_notes (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  week_start DATE NOT NULL,
  week_end DATE NOT NULL,
  body TEXT NOT NULL,
  absences INT NOT NULL DEFAULT 0,
  lates INT NOT NULL DEFAULT 0,
  new_results INT NOT NULL DEFAULT 0,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT weekly_parent_notes_body_check CHECK (length(trim(body)) > 0 AND length(body) <= 2000),
  CONSTRAINT weekly_parent_notes_counts_check CHECK (
    absences >= 0 AND lates >= 0 AND new_results >= 0
    AND (absences > 0 OR lates > 0 OR new_results > 0)
  ),
  CONSTRAINT weekly_parent_notes_week_check CHECK (week_end >= week_start)
);

CREATE UNIQUE INDEX IF NOT EXISTS weekly_parent_notes_student_week_uidx
  ON weekly_parent_notes (student_id, week_start);

CREATE INDEX IF NOT EXISTS weekly_parent_notes_sent_idx
  ON weekly_parent_notes (sent_at DESC);

CREATE TABLE IF NOT EXISTS weekly_parent_note_recipients (
  id UUID PRIMARY KEY,
  note_id UUID NOT NULL REFERENCES weekly_parent_notes(id) ON DELETE CASCADE,
  guardian_id UUID NOT NULL REFERENCES guardians(id) ON DELETE RESTRICT,
  portal_account_id UUID REFERENCES school_accounts(id) ON DELETE SET NULL,
  email TEXT,
  portal_status TEXT NOT NULL,
  email_status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT weekly_parent_note_recipients_portal_check CHECK (
    portal_status IN ('sent', 'skipped_no_portal', 'failed')
  ),
  CONSTRAINT weekly_parent_note_recipients_email_check CHECK (
    email_status IN ('queued', 'skipped_no_email', 'failed')
  )
);

CREATE INDEX IF NOT EXISTS weekly_parent_note_recipients_note_idx
  ON weekly_parent_note_recipients (note_id);
