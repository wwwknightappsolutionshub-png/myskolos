-- Family leave/exeat requests and guardian library loan requests (Target A, 2026-11-04).
-- Does not replace hostel_leave_outs or staff-issued library_loans.

CREATE TABLE IF NOT EXISTS family_leave_requests (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  leave_on DATE NOT NULL,
  leave_at TIME NOT NULL,
  comments TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT family_leave_requests_status CHECK (status IN ('open')),
  CONSTRAINT family_leave_requests_comments_len CHECK (char_length(comments) <= 500)
);

CREATE INDEX IF NOT EXISTS family_leave_requests_student_idx
  ON family_leave_requests (student_id, created_at DESC);

CREATE TABLE IF NOT EXISTS library_loan_requests (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  comments TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  decided_by UUID REFERENCES school_accounts(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT library_loan_requests_status CHECK (status IN ('open', 'accepted', 'declined', 'closed')),
  CONSTRAINT library_loan_requests_title_len CHECK (char_length(title) BETWEEN 1 AND 200),
  CONSTRAINT library_loan_requests_comments_len CHECK (char_length(comments) <= 500)
);

CREATE INDEX IF NOT EXISTS library_loan_requests_student_idx
  ON library_loan_requests (student_id, created_at DESC);

CREATE INDEX IF NOT EXISTS library_loan_requests_status_idx
  ON library_loan_requests (status, created_at DESC);
