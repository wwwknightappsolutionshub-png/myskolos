-- FEE-01 school-local fee schedules, invoices, manual payments and receipts.
-- Money is integer kobo with explicit currency (NGN launch default, not a legal rule).
-- Manual posting is staff-recorded, not bank/provider confirmation.
-- No Paystack/gateway tables. OD-08/OD-40 maker-checker and refunds remain OPEN.
-- Billing-scope key for invoice idempotency: UNIQUE(student_id, fee_schedule_id)
-- where status = 'issued'.

ALTER TABLE identifier_sequences DROP CONSTRAINT IF EXISTS identifier_sequences_kind_check;
ALTER TABLE identifier_sequences ADD CONSTRAINT identifier_sequences_kind_check
  CHECK (kind IN ('application', 'student', 'staff', 'invoice', 'payment', 'receipt'));

CREATE TABLE IF NOT EXISTS fee_schedules (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  academic_term_id UUID NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,
  class_group_id UUID NOT NULL REFERENCES class_groups(id) ON DELETE RESTRICT,
  currency TEXT NOT NULL DEFAULT 'NGN',
  due_on DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES school_accounts(id),
  CONSTRAINT fee_schedule_name_check CHECK (length(trim(name)) > 0 AND length(name) <= 160),
  CONSTRAINT fee_schedule_currency_check CHECK (currency = 'NGN'),
  CONSTRAINT fee_schedule_status_check CHECK (status IN ('draft', 'active', 'inactive'))
);

CREATE UNIQUE INDEX IF NOT EXISTS fee_schedules_scope_name_uidx
  ON fee_schedules (class_group_id, academic_term_id, lower(name));
CREATE INDEX IF NOT EXISTS fee_schedules_term_idx ON fee_schedules (academic_term_id, status);

CREATE TABLE IF NOT EXISTS fee_items (
  id UUID PRIMARY KEY,
  fee_schedule_id UUID NOT NULL REFERENCES fee_schedules(id) ON DELETE RESTRICT,
  code TEXT NOT NULL,
  description TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price_kobo BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fee_item_code_check CHECK (length(trim(code)) > 0 AND length(code) <= 40),
  CONSTRAINT fee_item_desc_check CHECK (length(trim(description)) > 0 AND length(description) <= 200),
  CONSTRAINT fee_item_qty_check CHECK (quantity >= 1 AND quantity <= 1000),
  CONSTRAINT fee_item_price_check CHECK (unit_price_kobo >= 0 AND unit_price_kobo <= 100000000000)
);

CREATE UNIQUE INDEX IF NOT EXISTS fee_items_code_uidx
  ON fee_items (fee_schedule_id, lower(code));

CREATE TABLE IF NOT EXISTS student_invoices (
  id UUID PRIMARY KEY,
  invoice_number TEXT NOT NULL,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  enrolment_id UUID NOT NULL REFERENCES student_enrolments(id) ON DELETE RESTRICT,
  class_group_id UUID NOT NULL REFERENCES class_groups(id) ON DELETE RESTRICT,
  academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
  academic_term_id UUID NOT NULL REFERENCES academic_terms(id) ON DELETE RESTRICT,
  fee_schedule_id UUID NOT NULL REFERENCES fee_schedules(id) ON DELETE RESTRICT,
  currency TEXT NOT NULL,
  due_on DATE NOT NULL,
  total_kobo BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'issued',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  issued_by UUID REFERENCES school_accounts(id),
  voided_at TIMESTAMPTZ,
  voided_by UUID REFERENCES school_accounts(id),
  void_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT invoice_number_check CHECK (length(trim(invoice_number)) > 0),
  CONSTRAINT invoice_currency_check CHECK (currency = 'NGN'),
  CONSTRAINT invoice_total_check CHECK (total_kobo >= 0),
  CONSTRAINT invoice_status_check CHECK (status IN ('issued', 'voided'))
);

CREATE UNIQUE INDEX IF NOT EXISTS student_invoices_number_uidx ON student_invoices (invoice_number);
CREATE UNIQUE INDEX IF NOT EXISTS student_invoices_billing_scope_uidx
  ON student_invoices (student_id, fee_schedule_id)
  WHERE status = 'issued';
CREATE INDEX IF NOT EXISTS student_invoices_student_idx ON student_invoices (student_id, status);
CREATE INDEX IF NOT EXISTS student_invoices_schedule_idx ON student_invoices (fee_schedule_id);

CREATE TABLE IF NOT EXISTS invoice_lines (
  id UUID PRIMARY KEY,
  invoice_id UUID NOT NULL REFERENCES student_invoices(id) ON DELETE RESTRICT,
  fee_item_id UUID REFERENCES fee_items(id) ON DELETE RESTRICT,
  code TEXT NOT NULL,
  description TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price_kobo BIGINT NOT NULL,
  line_total_kobo BIGINT NOT NULL,
  CONSTRAINT invoice_line_qty_check CHECK (quantity >= 1),
  CONSTRAINT invoice_line_price_check CHECK (unit_price_kobo >= 0),
  CONSTRAINT invoice_line_total_check CHECK (line_total_kobo = quantity * unit_price_kobo)
);

CREATE INDEX IF NOT EXISTS invoice_lines_invoice_idx ON invoice_lines (invoice_id);

CREATE TABLE IF NOT EXISTS fee_payments (
  id UUID PRIMARY KEY,
  payment_number TEXT NOT NULL,
  student_id UUID NOT NULL REFERENCES student_profiles(id) ON DELETE RESTRICT,
  amount_kobo BIGINT NOT NULL,
  currency TEXT NOT NULL,
  method TEXT NOT NULL,
  paid_on DATE NOT NULL,
  reference_text TEXT,
  confirmation TEXT NOT NULL DEFAULT 'staff_recorded',
  status TEXT NOT NULL DEFAULT 'posted',
  idempotency_key TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by UUID REFERENCES school_accounts(id),
  reversed_at TIMESTAMPTZ,
  reversed_by UUID REFERENCES school_accounts(id),
  reverse_reason TEXT,
  CONSTRAINT payment_number_check CHECK (length(trim(payment_number)) > 0),
  CONSTRAINT payment_amount_check CHECK (amount_kobo > 0),
  CONSTRAINT payment_currency_check CHECK (currency = 'NGN'),
  CONSTRAINT payment_method_check CHECK (method IN ('cash', 'bank_transfer', 'pos', 'other')),
  CONSTRAINT payment_confirmation_check CHECK (confirmation = 'staff_recorded'),
  CONSTRAINT payment_status_check CHECK (status IN ('posted', 'reversed')),
  CONSTRAINT payment_idempotency_check CHECK (length(trim(idempotency_key)) >= 8)
);

CREATE UNIQUE INDEX IF NOT EXISTS fee_payments_number_uidx ON fee_payments (payment_number);
CREATE UNIQUE INDEX IF NOT EXISTS fee_payments_idempotency_uidx ON fee_payments (idempotency_key);
CREATE INDEX IF NOT EXISTS fee_payments_student_idx ON fee_payments (student_id, status);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id UUID PRIMARY KEY,
  payment_id UUID NOT NULL REFERENCES fee_payments(id) ON DELETE RESTRICT,
  invoice_id UUID NOT NULL REFERENCES student_invoices(id) ON DELETE RESTRICT,
  amount_kobo BIGINT NOT NULL,
  CONSTRAINT allocation_amount_check CHECK (amount_kobo > 0),
  CONSTRAINT payment_allocations_unique UNIQUE (payment_id, invoice_id)
);

CREATE INDEX IF NOT EXISTS payment_allocations_invoice_idx ON payment_allocations (invoice_id);

CREATE TABLE IF NOT EXISTS payment_receipts (
  id UUID PRIMARY KEY,
  receipt_number TEXT NOT NULL,
  payment_id UUID NOT NULL REFERENCES fee_payments(id) ON DELETE RESTRICT,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  issued_by UUID REFERENCES school_accounts(id),
  CONSTRAINT receipt_number_check CHECK (length(trim(receipt_number)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS payment_receipts_number_uidx ON payment_receipts (receipt_number);
CREATE UNIQUE INDEX IF NOT EXISTS payment_receipts_payment_uidx ON payment_receipts (payment_id);

CREATE OR REPLACE FUNCTION fee_protect_issued_money()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_TABLE_NAME = 'invoice_lines' THEN
    RAISE EXCEPTION 'invoice lines are immutable'
      USING ERRCODE = 'P0001';
  END IF;
  IF TG_TABLE_NAME = 'payment_allocations' AND TG_OP IN ('UPDATE', 'DELETE') THEN
    RAISE EXCEPTION 'payment allocations are immutable'
      USING ERRCODE = 'P0001';
  END IF;
  IF TG_TABLE_NAME = 'student_invoices' AND TG_OP = 'UPDATE' THEN
    IF NEW.total_kobo IS DISTINCT FROM OLD.total_kobo
       OR NEW.student_id IS DISTINCT FROM OLD.student_id
       OR NEW.fee_schedule_id IS DISTINCT FROM OLD.fee_schedule_id
       OR NEW.currency IS DISTINCT FROM OLD.currency THEN
      RAISE EXCEPTION 'issued invoice amounts are immutable'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'fee_payments' AND TG_OP = 'UPDATE' THEN
    IF NEW.amount_kobo IS DISTINCT FROM OLD.amount_kobo
       OR NEW.currency IS DISTINCT FROM OLD.currency
       OR NEW.student_id IS DISTINCT FROM OLD.student_id THEN
      RAISE EXCEPTION 'posted payment amounts are immutable'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'finance records cannot be deleted'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS invoice_lines_immutable_trg ON invoice_lines;
CREATE TRIGGER invoice_lines_immutable_trg
  BEFORE UPDATE OR DELETE ON invoice_lines
  FOR EACH ROW EXECUTE PROCEDURE fee_protect_issued_money();

DROP TRIGGER IF EXISTS student_invoices_protect_trg ON student_invoices;
CREATE TRIGGER student_invoices_protect_trg
  BEFORE UPDATE OR DELETE ON student_invoices
  FOR EACH ROW EXECUTE PROCEDURE fee_protect_issued_money();

DROP TRIGGER IF EXISTS fee_payments_protect_trg ON fee_payments;
CREATE TRIGGER fee_payments_protect_trg
  BEFORE UPDATE OR DELETE ON fee_payments
  FOR EACH ROW EXECUTE PROCEDURE fee_protect_issued_money();

DROP TRIGGER IF EXISTS payment_allocations_protect_trg ON payment_allocations;
CREATE TRIGGER payment_allocations_protect_trg
  BEFORE UPDATE OR DELETE ON payment_allocations
  FOR EACH ROW EXECUTE PROCEDURE fee_protect_issued_money();
