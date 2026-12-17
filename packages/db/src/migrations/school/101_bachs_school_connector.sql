-- School-local Bachs destination-charge connector (platform default provider is Bachs).

ALTER TABLE school_payment_setup
  ADD COLUMN IF NOT EXISTS accept_online_payments BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE school_payment_setup
  ADD COLUMN IF NOT EXISTS bachs_destination_account_id TEXT;

ALTER TABLE school_payment_setup
  ADD COLUMN IF NOT EXISTS bachs_split_mode TEXT;

ALTER TABLE school_payment_setup
  ADD COLUMN IF NOT EXISTS bachs_transfer_amount_kobo BIGINT;

ALTER TABLE school_payment_setup
  ADD COLUMN IF NOT EXISTS bachs_platform_fee_kobo BIGINT;

COMMENT ON COLUMN school_payment_setup.bachs_destination_account_id IS
  'Bachs connected account id for destination charges (transfer_data). Required for parent checkout when platform default is Bachs.';
COMMENT ON COLUMN school_payment_setup.bachs_split_mode IS
  'Optional split: platform_fee or transfer_amount — mutually exclusive per Bachs API.';
COMMENT ON COLUMN school_payment_setup.accept_online_payments IS
  'School opt-in for parent card checkout via platform default gateway (not Paystack legacy fields alone).';

-- Legacy rows that already enabled Paystack opt-in map to online payments flag.
UPDATE school_payment_setup
SET accept_online_payments = true
WHERE accept_paystack = true AND accept_online_payments = false;