ALTER TABLE tenant_entitlements
  ADD COLUMN IF NOT EXISTS ai_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_monthly_token_allowance BIGINT NOT NULL DEFAULT 2000000,
  ADD COLUMN IF NOT EXISTS announcement_email_daily_cap INT NOT NULL DEFAULT 200;

ALTER TABLE tenant_entitlements
  DROP CONSTRAINT IF EXISTS tenant_entitlements_ai_tokens_check;
ALTER TABLE tenant_entitlements
  ADD CONSTRAINT tenant_entitlements_ai_tokens_check
  CHECK (ai_monthly_token_allowance >= 0 AND ai_monthly_token_allowance <= 1000000000);

ALTER TABLE tenant_entitlements
  DROP CONSTRAINT IF EXISTS tenant_entitlements_ann_email_cap_check;
ALTER TABLE tenant_entitlements
  ADD CONSTRAINT tenant_entitlements_ann_email_cap_check
  CHECK (announcement_email_daily_cap >= 0 AND announcement_email_daily_cap <= 100000);
