-- Slice 4: Web Push adapter (OD-09). Protocol-level — no named vendor (not FCM/OneSignal).
-- VAPID public is not a secret. Private key is env:/file: secret_ref, sealed at rest.
ALTER TABLE platform_messaging_settings
  ADD COLUMN IF NOT EXISTS push_adapter TEXT NOT NULL DEFAULT 'none';
ALTER TABLE platform_messaging_settings
  ADD COLUMN IF NOT EXISTS push_platform_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE platform_messaging_settings
  ADD COLUMN IF NOT EXISTS vapid_public_key TEXT;
ALTER TABLE platform_messaging_settings
  ADD COLUMN IF NOT EXISTS vapid_private_secret_ref_sealed TEXT;
ALTER TABLE platform_messaging_settings
  ADD COLUMN IF NOT EXISTS vapid_subject TEXT;

ALTER TABLE platform_messaging_settings
  DROP CONSTRAINT IF EXISTS platform_messaging_push_adapter_check;
ALTER TABLE platform_messaging_settings
  ADD CONSTRAINT platform_messaging_push_adapter_check
  CHECK (push_adapter IN ('none', 'outbox', 'web_push'));
