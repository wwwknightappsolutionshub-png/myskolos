-- Wave 7: lab SMS outbox adapter (provider-neutral). Does not name a live SMS vendor.
ALTER TABLE platform_messaging_settings
  DROP CONSTRAINT IF EXISTS platform_messaging_sms_adapter_check;

ALTER TABLE platform_messaging_settings
  ADD CONSTRAINT platform_messaging_sms_adapter_check
  CHECK (sms_adapter IN ('none', 'outbox', 'twilio', 'custom_http'));
