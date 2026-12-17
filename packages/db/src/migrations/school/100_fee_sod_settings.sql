-- PRODUCT-SPEC §5: configurable roles allowed to record fee payments (invoice create stays bursar/accounts in API).

ALTER TABLE school_control_settings
  ADD COLUMN IF NOT EXISTS fee_payment_record_roles JSONB NOT NULL
    DEFAULT '["bursar","accounts"]'::jsonb;

ALTER TABLE school_control_settings DROP CONSTRAINT IF EXISTS school_control_fee_payment_roles_check;
ALTER TABLE school_control_settings ADD CONSTRAINT school_control_fee_payment_roles_check
  CHECK (
    jsonb_typeof(fee_payment_record_roles) = 'array'
    AND jsonb_array_length(fee_payment_record_roles) >= 1
  );