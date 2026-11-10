-- Admin-raised discounts are approved and wait for accounts to apply.
-- Accounts-raised discounts wait for school_admin to approve.

ALTER TABLE student_fee_discount_rules
  ADD COLUMN IF NOT EXISTS applied_by UUID REFERENCES school_accounts(id),
  ADD COLUMN IF NOT EXISTS applied_at TIMESTAMPTZ;

ALTER TABLE student_fee_discount_rules DROP CONSTRAINT IF EXISTS discount_rule_status_check;
ALTER TABLE student_fee_discount_rules ADD CONSTRAINT discount_rule_status_check
  CHECK (status IN ('pending_approval', 'pending_apply', 'approved', 'rejected'));
