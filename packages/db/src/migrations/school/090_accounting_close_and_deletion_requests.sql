-- ACC-01 remainder (Step 13): academic-term period lock, cashbook review.
-- PRIV-03 / OD-33 LOCAL-DEFAULT: deletion *requests* for review — no automatic purge.
-- Not IFRS. Not a bank feed. Not Target B.

CREATE TABLE IF NOT EXISTS accounting_periods (
  id UUID PRIMARY KEY,
  academic_term_id UUID NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'open',
  locked_at TIMESTAMPTZ,
  locked_by UUID REFERENCES school_accounts(id),
  reopened_at TIMESTAMPTZ,
  reopened_by UUID REFERENCES school_accounts(id),
  reopen_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT accounting_periods_status_check CHECK (status IN ('open', 'locked')),
  CONSTRAINT accounting_periods_lock_check CHECK (
    (status = 'open' AND locked_at IS NULL AND locked_by IS NULL)
    OR (status = 'locked' AND locked_at IS NOT NULL AND locked_by IS NOT NULL)
  ),
  CONSTRAINT accounting_periods_reopen_reason_check CHECK (
    reopen_reason IS NULL OR (length(trim(reopen_reason)) >= 8 AND length(reopen_reason) <= 400)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS accounting_periods_term_uidx ON accounting_periods (academic_term_id);

CREATE TABLE IF NOT EXISTS cashbook_reconciliations (
  id UUID PRIMARY KEY,
  academic_term_id UUID NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,
  account_code TEXT NOT NULL,
  statement_ref TEXT NOT NULL,
  statement_closing_kobo BIGINT NOT NULL,
  book_closing_kobo BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  prepared_by UUID NOT NULL REFERENCES school_accounts(id),
  submitted_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES school_accounts(id),
  reviewed_at TIMESTAMPTZ,
  review_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cashbook_account_check CHECK (length(trim(account_code)) >= 3 AND length(account_code) <= 16),
  CONSTRAINT cashbook_statement_ref_check CHECK (
    length(trim(statement_ref)) >= 3 AND length(statement_ref) <= 80
  ),
  CONSTRAINT cashbook_statement_kobo_check CHECK (
    statement_closing_kobo >= 0 AND statement_closing_kobo <= 100000000000
  ),
  CONSTRAINT cashbook_book_kobo_check CHECK (
    book_closing_kobo >= -100000000000 AND book_closing_kobo <= 100000000000
  ),
  CONSTRAINT cashbook_status_check CHECK (status IN ('draft', 'submitted', 'reviewed', 'rejected')),
  CONSTRAINT cashbook_review_note_check CHECK (
    review_note IS NULL OR (length(trim(review_note)) >= 3 AND length(review_note) <= 400)
  )
);
CREATE INDEX IF NOT EXISTS cashbook_reconciliations_term_idx
  ON cashbook_reconciliations (academic_term_id, created_at DESC);

CREATE TABLE IF NOT EXISTS account_deletion_requests (
  id UUID PRIMARY KEY,
  requester_account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  request_kind TEXT NOT NULL,
  subject_note TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewer_account_id UUID REFERENCES school_accounts(id),
  reviewed_at TIMESTAMPTZ,
  review_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT deletion_kind_check CHECK (request_kind IN ('own_login', 'linked_child', 'staff_record')),
  CONSTRAINT deletion_status_check CHECK (status IN ('pending', 'recorded', 'declined')),
  CONSTRAINT deletion_subject_check CHECK (length(trim(subject_note)) >= 8 AND length(subject_note) <= 400),
  CONSTRAINT deletion_review_note_check CHECK (
    review_note IS NULL OR (length(trim(review_note)) >= 3 AND length(review_note) <= 400)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS account_deletion_requests_open_uidx
  ON account_deletion_requests (requester_account_id, request_kind)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS account_deletion_requests_status_idx
  ON account_deletion_requests (status, created_at DESC);
