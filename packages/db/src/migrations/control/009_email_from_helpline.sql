-- Default system From address for transactional + onboarding reminder email.
-- Platform Owner may change from_address via /platform/email (non-destructive).

UPDATE platform_email_settings
SET from_address = 'helpline@myskolos.com',
    updated_at = now()
WHERE id = 1
  AND (from_address IS NULL OR btrim(from_address) = '');

INSERT INTO platform_email_settings (id, mode, from_address)
VALUES (1, 'outbox', 'helpline@myskolos.com')
ON CONFLICT (id) DO NOTHING;
