-- Student bio extended fields, enrolment teacher history helpers,
-- invoice payment promises for Fees & Accounts tab.

ALTER TABLE student_profiles
  ADD COLUMN IF NOT EXISTS nationality TEXT,
  ADD COLUMN IF NOT EXISTS religion TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS state_of_origin TEXT,
  ADD COLUMN IF NOT EXISTS transport_this_term TEXT,
  ADD COLUMN IF NOT EXISTS library_books_out TEXT,
  ADD COLUMN IF NOT EXISTS hostel_this_term TEXT,
  ADD COLUMN IF NOT EXISTS fee_payment_risk TEXT;

ALTER TABLE student_profiles DROP CONSTRAINT IF EXISTS student_fee_payment_risk_check;
ALTER TABLE student_profiles
  ADD CONSTRAINT student_fee_payment_risk_check
  CHECK (
    fee_payment_risk IS NULL
    OR fee_payment_risk IN ('too_new', 'low', 'medium', 'high', 'critical')
  );

ALTER TABLE student_invoices
  ADD COLUMN IF NOT EXISTS promised_pay_on DATE,
  ADD COLUMN IF NOT EXISTS promised_note TEXT,
  ADD COLUMN IF NOT EXISTS promised_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS promised_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS student_invoices_promised_pay_on_idx
  ON student_invoices (promised_pay_on)
  WHERE promised_pay_on IS NOT NULL AND status = 'issued';
