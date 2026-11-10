-- DEC-INT-01/07/08/09 (2026-11-08): platform per-school gates and the school's WhatsApp number.
-- SMS and WhatsApp per-school platform flags already live on tenants.sms_enabled / whatsapp_enabled.
-- The school cannot set verification to verified. A number change waits for a named provider.

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS platform_email_allowed BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS platform_web_push_allowed BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS whatsapp_e164 TEXT;
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS whatsapp_verification TEXT NOT NULL DEFAULT 'none';

ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_whatsapp_verification_check;
ALTER TABLE tenants
  ADD CONSTRAINT tenants_whatsapp_verification_check
  CHECK (whatsapp_verification IN ('none', 'pending', 'verified', 'rejected'));

CREATE UNIQUE INDEX IF NOT EXISTS tenants_whatsapp_e164_unique
  ON tenants (whatsapp_e164)
  WHERE whatsapp_e164 IS NOT NULL;
