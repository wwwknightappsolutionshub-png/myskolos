-- Wave 4 school money (no live Paystack): staff bank details for offline payroll
-- export; PIN sales linked to a school-local invoice. Confirmation remains staff_recorded.

ALTER TABLE staff_profiles
  ADD COLUMN IF NOT EXISTS bank_name TEXT,
  ADD COLUMN IF NOT EXISTS account_name TEXT,
  ADD COLUMN IF NOT EXISTS account_number TEXT;

ALTER TABLE staff_profiles DROP CONSTRAINT IF EXISTS staff_profiles_bank_name_len;
ALTER TABLE staff_profiles
  ADD CONSTRAINT staff_profiles_bank_name_len
  CHECK (bank_name IS NULL OR (length(trim(bank_name)) > 0 AND length(bank_name) <= 80));

ALTER TABLE staff_profiles DROP CONSTRAINT IF EXISTS staff_profiles_account_name_len;
ALTER TABLE staff_profiles
  ADD CONSTRAINT staff_profiles_account_name_len
  CHECK (account_name IS NULL OR (length(trim(account_name)) > 0 AND length(account_name) <= 120));

ALTER TABLE staff_profiles DROP CONSTRAINT IF EXISTS staff_profiles_account_number_fmt;
ALTER TABLE staff_profiles
  ADD CONSTRAINT staff_profiles_account_number_fmt
  CHECK (account_number IS NULL OR account_number ~ '^[0-9]{10}$');

CREATE TABLE IF NOT EXISTS result_pin_sales (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES student_profiles (id) ON DELETE RESTRICT,
  academic_term_id UUID NOT NULL REFERENCES academic_terms (id) ON DELETE RESTRICT,
  fee_schedule_id UUID NOT NULL REFERENCES fee_schedules (id) ON DELETE RESTRICT,
  invoice_id UUID NOT NULL REFERENCES student_invoices (id) ON DELETE RESTRICT,
  quantity INT NOT NULL,
  unit_price_kobo BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'invoiced',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL REFERENCES school_accounts (id) ON DELETE RESTRICT,
  issued_at TIMESTAMPTZ,
  issued_by UUID REFERENCES school_accounts (id) ON DELETE SET NULL,
  CONSTRAINT result_pin_sales_qty_check CHECK (quantity > 0 AND quantity <= 200),
  CONSTRAINT result_pin_sales_price_check CHECK (unit_price_kobo > 0 AND unit_price_kobo <= 100000000000),
  CONSTRAINT result_pin_sales_status_check CHECK (status IN ('invoiced', 'issued'))
);

CREATE UNIQUE INDEX IF NOT EXISTS result_pin_sales_invoice_uidx ON result_pin_sales (invoice_id);
CREATE INDEX IF NOT EXISTS result_pin_sales_student_idx ON result_pin_sales (student_id, created_at DESC);

ALTER TABLE result_pins
  ADD COLUMN IF NOT EXISTS sale_id UUID REFERENCES result_pin_sales (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS result_pins_unsold_term_idx
  ON result_pins (academic_term_id, serial)
  WHERE status = 'active' AND sale_id IS NULL;
