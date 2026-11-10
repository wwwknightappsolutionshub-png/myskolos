-- Platform Provider SMS (Twilio | Custom HTTP) and WhatsApp (Custom HTTP).
-- Secret refs are stored sealed (AES-256-GCM). GET never returns secret values.

ALTER TABLE platform_plans
  ADD COLUMN IF NOT EXISTS sms_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE platform_plans
  ADD COLUMN IF NOT EXISTS whatsapp_enabled BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS sms_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS whatsapp_enabled BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS platform_messaging_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  sms_adapter TEXT NOT NULL DEFAULT 'none',
  sms_platform_enabled BOOLEAN NOT NULL DEFAULT false,
  sms_sender_id TEXT,
  sms_account_sid_sealed TEXT,
  sms_auth_secret_ref_sealed TEXT,
  sms_custom_url TEXT,
  sms_custom_secret_ref_sealed TEXT,
  wa_platform_enabled BOOLEAN NOT NULL DEFAULT false,
  wa_custom_url TEXT,
  wa_custom_secret_ref_sealed TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by_platform_account_id UUID REFERENCES platform_accounts(id),
  CONSTRAINT platform_messaging_sms_adapter_check CHECK (
    sms_adapter IN ('none', 'twilio', 'custom_http')
  )
);

INSERT INTO platform_messaging_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;
