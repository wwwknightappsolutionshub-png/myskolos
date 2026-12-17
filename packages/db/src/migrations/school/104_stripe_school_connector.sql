ALTER TABLE school_payment_setup
  ADD COLUMN IF NOT EXISTS stripe_connected_account_id TEXT;

ALTER TABLE school_payment_setup
  ADD COLUMN IF NOT EXISTS stripe_platform_fee_kobo BIGINT;

COMMENT ON COLUMN school_payment_setup.stripe_connected_account_id IS
  'Stripe Connect connected account id (acct_…) for destination charges on parent checkout.';
COMMENT ON COLUMN school_payment_setup.stripe_platform_fee_kobo IS
  'Optional platform application_fee_amount on Checkout (NGN kobo).';