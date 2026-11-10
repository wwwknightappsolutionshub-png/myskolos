-- Memo general ledger + standing-discount maker-checker.
-- Not IFRS, not a bank, not Paystack. Integer kobo, currency NGN.

ALTER TABLE identifier_sequences DROP CONSTRAINT IF EXISTS identifier_sequences_kind_check;
ALTER TABLE identifier_sequences ADD CONSTRAINT identifier_sequences_kind_check
  CHECK (kind IN (
    'application', 'student', 'staff', 'invoice', 'payment', 'receipt', 'payroll',
    'announcement', 'document', 'import', 'refund', 'expense', 'journal'
  ));

ALTER TABLE student_fee_discount_rules
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending_approval',
  ADD COLUMN IF NOT EXISTS submitted_by UUID REFERENCES school_accounts(id),
  ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES school_accounts(id),
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

-- Rules created before this checker existed were already live.
UPDATE student_fee_discount_rules
SET status = 'approved',
    submitted_by = COALESCE(submitted_by, created_by),
    submitted_at = COALESCE(submitted_at, created_at),
    approved_by = COALESCE(approved_by, created_by),
    approved_at = COALESCE(approved_at, created_at)
WHERE approved_at IS NULL;

ALTER TABLE student_fee_discount_rules DROP CONSTRAINT IF EXISTS discount_rule_status_check;
ALTER TABLE student_fee_discount_rules ADD CONSTRAINT discount_rule_status_check
  CHECK (status IN ('pending_approval', 'approved', 'rejected'));

CREATE INDEX IF NOT EXISTS student_fee_discount_rules_status_idx
  ON student_fee_discount_rules (status, student_id);

CREATE TABLE IF NOT EXISTS ledger_journals (
  id UUID PRIMARY KEY,
  journal_number TEXT NOT NULL,
  occurred_on DATE NOT NULL,
  source_type TEXT NOT NULL,
  source_id UUID NOT NULL,
  narration TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT ledger_journals_number_check CHECK (length(trim(journal_number)) > 0),
  CONSTRAINT ledger_journals_source_check CHECK (
    source_type IN ('invoice', 'payment', 'refund', 'expense', 'payroll')
  ),
  CONSTRAINT ledger_journals_narration_check CHECK (
    length(trim(narration)) >= 3 AND length(narration) <= 400
  ),
  CONSTRAINT ledger_journals_currency_check CHECK (currency = 'NGN')
);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_journals_number_uidx ON ledger_journals (journal_number);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_journals_source_uidx ON ledger_journals (source_type, source_id);
CREATE INDEX IF NOT EXISTS ledger_journals_occurred_idx ON ledger_journals (occurred_on DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS ledger_journal_lines (
  id UUID PRIMARY KEY,
  journal_id UUID NOT NULL REFERENCES ledger_journals(id) ON DELETE RESTRICT,
  seq INTEGER NOT NULL,
  account_code TEXT NOT NULL,
  account_name TEXT NOT NULL,
  debit_kobo BIGINT NOT NULL DEFAULT 0,
  credit_kobo BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT ledger_journal_lines_seq_check CHECK (seq >= 1),
  CONSTRAINT ledger_journal_lines_account_check CHECK (
    length(trim(account_code)) >= 3 AND length(account_code) <= 16
    AND length(trim(account_name)) >= 3 AND length(account_name) <= 80
  ),
  CONSTRAINT ledger_journal_lines_money_check CHECK (
    debit_kobo >= 0 AND credit_kobo >= 0
    AND debit_kobo <= 100000000000 AND credit_kobo <= 100000000000
    AND (debit_kobo = 0) <> (credit_kobo = 0)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_journal_lines_seq_uidx ON ledger_journal_lines (journal_id, seq);
CREATE INDEX IF NOT EXISTS ledger_journal_lines_account_idx ON ledger_journal_lines (account_code);
