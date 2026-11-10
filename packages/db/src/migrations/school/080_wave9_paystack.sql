-- Wave 9: school-local Paystack intent copies + gateway_confirmed fee payments.
-- Live secrets are not stored here. SaaS invoices stay on the control plane.

ALTER TABLE fee_payments DROP CONSTRAINT IF EXISTS payment_method_check;
ALTER TABLE fee_payments ADD CONSTRAINT payment_method_check
  CHECK (method IN ('cash', 'bank_transfer', 'pos', 'other', 'paystack'));

ALTER TABLE fee_payments DROP CONSTRAINT IF EXISTS payment_confirmation_check;
ALTER TABLE fee_payments ADD CONSTRAINT payment_confirmation_check
  CHECK (confirmation IN ('staff_recorded', 'gateway_confirmed'));

ALTER TABLE school_payment_setup
  ADD COLUMN IF NOT EXISTS pin_unit_price_kobo BIGINT NOT NULL DEFAULT 50000;

ALTER TABLE school_payment_setup DROP CONSTRAINT IF EXISTS school_payment_setup_pin_price_check;
ALTER TABLE school_payment_setup ADD CONSTRAINT school_payment_setup_pin_price_check
  CHECK (pin_unit_price_kobo > 0 AND pin_unit_price_kobo <= 100000000000);

CREATE TABLE IF NOT EXISTS paystack_checkout_intents (
  id UUID PRIMARY KEY,
  kind TEXT NOT NULL,
  reference TEXT NOT NULL,
  amount_kobo BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  invoice_id UUID REFERENCES student_invoices(id) ON DELETE RESTRICT,
  student_id UUID REFERENCES student_profiles(id) ON DELETE RESTRICT,
  pin_sale_id UUID REFERENCES result_pin_sales(id) ON DELETE RESTRICT,
  payroll_run_id UUID REFERENCES payroll_runs(id) ON DELETE RESTRICT,
  initiated_by UUID REFERENCES school_accounts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ,
  CONSTRAINT paystack_checkout_intents_kind_check CHECK (
    kind IN ('school_fee', 'pin_sale', 'payroll_payout')
  ),
  CONSTRAINT paystack_checkout_intents_status_check CHECK (
    status IN ('pending', 'initialized', 'paid', 'failed')
  ),
  CONSTRAINT paystack_checkout_intents_amount_pos CHECK (amount_kobo > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS paystack_checkout_intents_reference_uidx
  ON paystack_checkout_intents (reference);
