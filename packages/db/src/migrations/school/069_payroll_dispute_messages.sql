-- Conversation replies on payslip deduction tickets.
-- school_admin (owner), bursar/accounts, and the raising staff may reply.
-- Does not pay, finalize, or edit posted payroll amounts (OD-40).

CREATE TABLE IF NOT EXISTS payroll_dispute_messages (
  id UUID PRIMARY KEY,
  dispute_id UUID NOT NULL REFERENCES payroll_disputes(id) ON DELETE CASCADE,
  author_account_id UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT payroll_dispute_messages_body_len CHECK (char_length(body) BETWEEN 2 AND 800)
);

CREATE INDEX IF NOT EXISTS payroll_dispute_messages_dispute_idx
  ON payroll_dispute_messages (dispute_id, created_at);
