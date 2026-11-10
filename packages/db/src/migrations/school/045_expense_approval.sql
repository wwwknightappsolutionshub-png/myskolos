-- Expense maker-checker: counterpart must approve before net position / journal.
ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending_approval',
  ADD COLUMN IF NOT EXISTS awaiting_role TEXT,
  ADD COLUMN IF NOT EXISTS submitted_by UUID REFERENCES school_accounts(id),
  ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES school_accounts(id),
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

UPDATE expenses
SET status = 'approved',
    submitted_by = COALESCE(submitted_by, created_by),
    submitted_at = COALESCE(submitted_at, created_at),
    approved_by = COALESCE(approved_by, created_by),
    approved_at = COALESCE(approved_at, created_at),
    awaiting_role = NULL
WHERE status = 'pending_approval' AND approved_at IS NULL AND submitted_at IS NULL;

ALTER TABLE expenses DROP CONSTRAINT IF EXISTS expenses_status_check;
ALTER TABLE expenses ADD CONSTRAINT expenses_status_check
  CHECK (status IN ('pending_approval', 'approved', 'rejected'));

ALTER TABLE expenses DROP CONSTRAINT IF EXISTS expenses_awaiting_role_check;
ALTER TABLE expenses ADD CONSTRAINT expenses_awaiting_role_check
  CHECK (awaiting_role IS NULL OR awaiting_role IN ('school_admin', 'finance'));

CREATE INDEX IF NOT EXISTS expenses_status_idx ON expenses (status, incurred_on);
