-- School Flutterwave subaccount split connector (platform default provider = flutterwave).

ALTER TABLE school_payment_setup
  ADD COLUMN IF NOT EXISTS flutterwave_subaccount_id TEXT;

ALTER TABLE school_payment_setup
  ADD COLUMN IF NOT EXISTS flutterwave_platform_fee_kobo BIGINT;

COMMENT ON COLUMN school_payment_setup.flutterwave_subaccount_id IS
  'Flutterwave collection subaccount id (data.subaccount_id, RS_…) for split payments on parent checkout.';
COMMENT ON COLUMN school_payment_setup.flutterwave_platform_fee_kobo IS
  'Optional platform commission via transaction_charge_type flat_subaccount (NGN major units = kobo/100).';