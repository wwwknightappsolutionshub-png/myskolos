-- Staff salary-advance *requests* (Target A). This does not pay or finalize payroll (OD-40).

ALTER TABLE identifier_sequences DROP CONSTRAINT IF EXISTS identifier_sequences_kind_check;
ALTER TABLE identifier_sequences ADD CONSTRAINT identifier_sequences_kind_check
  CHECK (kind IN (
    'application', 'student', 'staff', 'invoice', 'payment', 'receipt', 'payroll',
    'announcement', 'document', 'import', 'refund', 'expense', 'journal',
    'payroll_dispute', 'payroll_advance'
  ));

CREATE TABLE IF NOT EXISTS payroll_advance_requests (
  id UUID PRIMARY KEY,
  ticket_number TEXT NOT NULL,
  staff_id UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE RESTRICT,
  requested_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  amount_kobo INTEGER NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  decided_by UUID REFERENCES school_accounts(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT payroll_advance_ticket_uidx UNIQUE (ticket_number),
  CONSTRAINT payroll_advance_amount_check CHECK (amount_kobo > 0 AND amount_kobo <= 500000000),
  CONSTRAINT payroll_advance_reason_len CHECK (char_length(reason) BETWEEN 10 AND 800),
  CONSTRAINT payroll_advance_status_check CHECK (status IN ('open', 'accepted', 'declined', 'closed'))
);

CREATE INDEX IF NOT EXISTS payroll_advance_staff_idx
  ON payroll_advance_requests (staff_id, created_at DESC);
