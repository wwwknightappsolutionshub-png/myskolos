-- Class-teacher register comments (past days) + staff payslip deduction disputes.
-- Dispute tickets notify school_admin / bursar / accounts; they do not pay or finalize payroll (OD-40).

ALTER TABLE attendance_sessions
  ADD COLUMN IF NOT EXISTS teacher_comment TEXT;

ALTER TABLE attendance_sessions
  DROP CONSTRAINT IF EXISTS attendance_sessions_comment_len;
ALTER TABLE attendance_sessions
  ADD CONSTRAINT attendance_sessions_comment_len
  CHECK (teacher_comment IS NULL OR char_length(teacher_comment) <= 500);

ALTER TABLE identifier_sequences DROP CONSTRAINT IF EXISTS identifier_sequences_kind_check;
ALTER TABLE identifier_sequences ADD CONSTRAINT identifier_sequences_kind_check
  CHECK (kind IN (
    'application', 'student', 'staff', 'invoice', 'payment', 'receipt', 'payroll',
    'announcement', 'document', 'import', 'refund', 'expense', 'journal',
    'payroll_dispute'
  ));

CREATE TABLE IF NOT EXISTS payroll_disputes (
  id UUID PRIMARY KEY,
  ticket_number TEXT NOT NULL,
  payroll_entry_id UUID NOT NULL REFERENCES payroll_entries(id) ON DELETE RESTRICT,
  staff_id UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE RESTRICT,
  raised_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  line_code TEXT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT payroll_disputes_ticket_uidx UNIQUE (ticket_number),
  CONSTRAINT payroll_disputes_status_check CHECK (status IN ('open', 'closed')),
  CONSTRAINT payroll_disputes_reason_len CHECK (char_length(reason) BETWEEN 10 AND 800),
  CONSTRAINT payroll_disputes_line_code_len CHECK (line_code IS NULL OR char_length(line_code) <= 40)
);

CREATE UNIQUE INDEX IF NOT EXISTS payroll_disputes_open_entry_uidx
  ON payroll_disputes (payroll_entry_id)
  WHERE status = 'open';

CREATE INDEX IF NOT EXISTS payroll_disputes_staff_idx ON payroll_disputes (staff_id);
CREATE INDEX IF NOT EXISTS payroll_disputes_status_idx ON payroll_disputes (status);
