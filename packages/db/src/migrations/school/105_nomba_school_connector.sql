ALTER TABLE school_payment_setup
  ADD COLUMN IF NOT EXISTS nomba_subaccount_id TEXT;

ALTER TABLE school_payment_setup
  ADD COLUMN IF NOT EXISTS nomba_platform_fee_kobo BIGINT;

COMMENT ON COLUMN school_payment_setup.nomba_subaccount_id IS
  'Nomba sub-account accountId to credit on checkout order (order.accountId).';
COMMENT ON COLUMN school_payment_setup.nomba_platform_fee_kobo IS
  'Optional platform split fee (NGN kobo) via splitRequest when documented.';