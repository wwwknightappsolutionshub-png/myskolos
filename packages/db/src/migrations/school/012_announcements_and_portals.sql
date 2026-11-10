-- COM-01 in-app announcements + POR-01 school-local portal account links.
-- OD-14 remains OPEN: no public self-registration.
-- A guardian relationship does not grant portal access until an admin links an account.
-- Audience is resolved from school records; no recipient list is stored as authorization.

ALTER TABLE identifier_sequences DROP CONSTRAINT IF EXISTS identifier_sequences_kind_check;
ALTER TABLE identifier_sequences ADD CONSTRAINT identifier_sequences_kind_check
  CHECK (kind IN (
    'application', 'student', 'staff', 'invoice', 'payment', 'receipt', 'payroll', 'announcement'
  ));

ALTER TABLE guardians
  ADD COLUMN IF NOT EXISTS account_id UUID UNIQUE REFERENCES school_accounts(id) ON DELETE RESTRICT;

ALTER TABLE student_profiles
  ADD COLUMN IF NOT EXISTS account_id UUID UNIQUE REFERENCES school_accounts(id) ON DELETE RESTRICT;

CREATE TABLE IF NOT EXISTS announcements (
  id UUID PRIMARY KEY,
  announcement_number TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  audience_type TEXT NOT NULL,
  class_group_id UUID REFERENCES class_groups(id) ON DELETE RESTRICT,
  published_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT announcements_number_nonempty CHECK (length(trim(announcement_number)) > 0),
  CONSTRAINT announcements_title_nonempty CHECK (length(trim(title)) > 0),
  CONSTRAINT announcements_body_nonempty CHECK (length(trim(body)) > 0),
  CONSTRAINT announcements_status_check CHECK (status IN ('draft', 'published', 'archived')),
  CONSTRAINT announcements_audience_check CHECK (
    audience_type IN ('school', 'staff', 'students', 'guardians', 'class')
  ),
  CONSTRAINT announcements_class_required CHECK (
    (audience_type = 'class' AND class_group_id IS NOT NULL)
    OR (audience_type <> 'class' AND class_group_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS announcements_number_uidx
  ON announcements (lower(announcement_number));
CREATE INDEX IF NOT EXISTS announcements_status_idx ON announcements (status, created_at DESC);
CREATE INDEX IF NOT EXISTS announcements_audience_idx ON announcements (audience_type, class_group_id);
