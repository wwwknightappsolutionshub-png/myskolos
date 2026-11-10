-- FEE-01 depth: invoice discounts (frozen at issue) and staff-recorded refunds.
-- Post-issuance discount mutation remains prohibited (use void+reissue when unpaid).
-- Maker-checker / bursar role remain OPEN (OD-40); school_admin only.
-- Refunds are staff_recorded internal records, not bank-confirmed settlement.
-- Reversal semantics unchanged: reversed payments exclude allocations and refunds from balances.

ALTER TABLE identifier_sequences DROP CONSTRAINT IF EXISTS identifier_sequences_kind_check;
ALTER TABLE identifier_sequences ADD CONSTRAINT identifier_sequences_kind_check
  CHECK (kind IN (
    'application', 'student', 'staff', 'invoice', 'payment', 'receipt', 'payroll',
    'announcement', 'document', 'import', 'refund'
  ));

ALTER TABLE student_invoices
  ADD COLUMN IF NOT EXISTS gross_kobo BIGINT,
  ADD COLUMN IF NOT EXISTS discount_kobo BIGINT NOT NULL DEFAULT 0;

UPDATE student_invoices
SET gross_kobo = total_kobo
WHERE gross_kobo IS NULL;

ALTER TABLE student_invoices
  ALTER COLUMN gross_kobo SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'invoice_gross_check'
  ) THEN
    ALTER TABLE student_invoices
      ADD CONSTRAINT invoice_gross_check CHECK (gross_kobo >= 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'invoice_discount_check'
  ) THEN
    ALTER TABLE student_invoices
      ADD CONSTRAINT invoice_discount_check
      CHECK (discount_kobo >= 0 AND discount_kobo <= gross_kobo);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'invoice_total_matches_net_check'
  ) THEN
    ALTER TABLE student_invoices
      ADD CONSTRAINT invoice_total_matches_net_check
      CHECK (total_kobo = gross_kobo - discount_kobo);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS invoice_discounts (
  id UUID PRIMARY KEY,
  invoice_id UUID NOT NULL REFERENCES student_invoices(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL,
  basis_value BIGINT NOT NULL,
  amount_kobo BIGINT NOT NULL,
  reason TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  applied_by UUID REFERENCES school_accounts(id),
  CONSTRAINT invoice_discount_kind_check CHECK (kind IN ('fixed', 'percent')),
  CONSTRAINT invoice_discount_basis_check CHECK (basis_value > 0),
  CONSTRAINT invoice_discount_amount_check CHECK (amount_kobo > 0),
  CONSTRAINT invoice_discount_reason_check CHECK (length(trim(reason)) >= 3 AND length(reason) <= 500)
);

CREATE UNIQUE INDEX IF NOT EXISTS invoice_discounts_invoice_uidx ON invoice_discounts (invoice_id);

CREATE TABLE IF NOT EXISTS payment_refunds (
  id UUID PRIMARY KEY,
  refund_number TEXT NOT NULL,
  payment_id UUID NOT NULL REFERENCES fee_payments(id) ON DELETE RESTRICT,
  invoice_id UUID NOT NULL REFERENCES student_invoices(id) ON DELETE RESTRICT,
  amount_kobo BIGINT NOT NULL,
  currency TEXT NOT NULL,
  reason TEXT NOT NULL,
  confirmation TEXT NOT NULL DEFAULT 'staff_recorded',
  status TEXT NOT NULL DEFAULT 'recorded',
  idempotency_key TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by UUID REFERENCES school_accounts(id),
  CONSTRAINT refund_number_check CHECK (length(trim(refund_number)) > 0),
  CONSTRAINT refund_amount_check CHECK (amount_kobo > 0 AND amount_kobo <= 100000000000),
  CONSTRAINT refund_currency_check CHECK (currency = 'NGN'),
  CONSTRAINT refund_confirmation_check CHECK (confirmation = 'staff_recorded'),
  CONSTRAINT refund_status_check CHECK (status = 'recorded'),
  CONSTRAINT refund_reason_check CHECK (length(trim(reason)) >= 3 AND length(reason) <= 500),
  CONSTRAINT refund_idempotency_check CHECK (length(trim(idempotency_key)) >= 8)
);

CREATE UNIQUE INDEX IF NOT EXISTS payment_refunds_number_uidx ON payment_refunds (refund_number);
CREATE UNIQUE INDEX IF NOT EXISTS payment_refunds_idempotency_uidx ON payment_refunds (idempotency_key);
CREATE INDEX IF NOT EXISTS payment_refunds_payment_idx ON payment_refunds (payment_id, status);
CREATE INDEX IF NOT EXISTS payment_refunds_invoice_idx ON payment_refunds (invoice_id, status);

CREATE OR REPLACE FUNCTION fee_protect_issued_money()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_TABLE_NAME = 'invoice_lines' THEN
    RAISE EXCEPTION 'invoice lines are immutable'
      USING ERRCODE = 'P0001';
  END IF;
  IF TG_TABLE_NAME = 'invoice_discounts' THEN
    RAISE EXCEPTION 'invoice discounts are immutable'
      USING ERRCODE = 'P0001';
  END IF;
  IF TG_TABLE_NAME = 'payment_allocations' AND TG_OP IN ('UPDATE', 'DELETE') THEN
    RAISE EXCEPTION 'payment allocations are immutable'
      USING ERRCODE = 'P0001';
  END IF;
  IF TG_TABLE_NAME = 'payment_refunds' AND TG_OP IN ('UPDATE', 'DELETE') THEN
    RAISE EXCEPTION 'payment refunds are immutable'
      USING ERRCODE = 'P0001';
  END IF;
  IF TG_TABLE_NAME = 'student_invoices' AND TG_OP = 'UPDATE' THEN
    IF NEW.total_kobo IS DISTINCT FROM OLD.total_kobo
       OR NEW.gross_kobo IS DISTINCT FROM OLD.gross_kobo
       OR NEW.discount_kobo IS DISTINCT FROM OLD.discount_kobo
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

DROP TRIGGER IF EXISTS invoice_discounts_immutable_trg ON invoice_discounts;
CREATE TRIGGER invoice_discounts_immutable_trg
  BEFORE UPDATE OR DELETE ON invoice_discounts
  FOR EACH ROW EXECUTE PROCEDURE fee_protect_issued_money();

DROP TRIGGER IF EXISTS payment_refunds_immutable_trg ON payment_refunds;
CREATE TRIGGER payment_refunds_immutable_trg
  BEFORE UPDATE OR DELETE ON payment_refunds
  FOR EACH ROW EXECUTE PROCEDURE fee_protect_issued_money();
