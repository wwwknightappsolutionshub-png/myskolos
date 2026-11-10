-- Platform Provider Integration Management Centre (Step 16 local, 2026-11-08).
-- Sample rows are configuration examples. They do not enable live delivery.
-- Secret material is stored only as a sealed secret reference, never as a password column.

CREATE TABLE IF NOT EXISTS platform_provider_configs (
  id UUID PRIMARY KEY,
  kind TEXT NOT NULL,
  display_name TEXT NOT NULL,
  provider_type TEXT NOT NULL DEFAULT 'unspecified',
  account_ref TEXT,
  delivery_method TEXT,
  endpoint_url TEXT,
  smtp_host TEXT,
  smtp_port INT,
  security_mode TEXT,
  sender_name TEXT,
  sender_email TEXT,
  reply_to TEXT,
  username TEXT,
  secret_ref_sealed TEXT,
  webhook_url TEXT,
  webhook_secret_ref_sealed TEXT,
  timeout_ms INT NOT NULL DEFAULT 10000,
  retry_max INT NOT NULL DEFAULT 3,
  rate_limit_per_minute INT NOT NULL DEFAULT 60,
  test_mode BOOLEAN NOT NULL DEFAULT true,
  config_status TEXT NOT NULL DEFAULT 'awaiting_configuration',
  global_enabled BOOLEAN NOT NULL DEFAULT false,
  is_central BOOLEAN NOT NULL DEFAULT false,
  is_sample BOOLEAN NOT NULL DEFAULT false,
  environment TEXT NOT NULL DEFAULT 'development',
  country_region TEXT,
  default_country_code TEXT,
  message_encoding TEXT,
  segment_limit INT,
  supported_message_types TEXT,
  template_notes TEXT,
  vapid_public_key TEXT,
  vapid_subject TEXT,
  key_rotated_at TIMESTAMPTZ,
  organisation_name TEXT,
  category TEXT,
  auth_type TEXT,
  scopes TEXT,
  data_direction TEXT,
  operations TEXT,
  sync_frequency TEXT,
  data_classification TEXT,
  approval_status TEXT NOT NULL DEFAULT 'unapproved',
  approval_evidence TEXT,
  technical_status TEXT NOT NULL DEFAULT 'unverified',
  activation_status TEXT NOT NULL DEFAULT 'inactive',
  notes TEXT,
  revision INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID,
  updated_by UUID,
  CONSTRAINT platform_provider_kind_check CHECK (
    kind IN ('email', 'sms', 'whatsapp', 'web_push', 'education')
  ),
  CONSTRAINT platform_provider_status_check CHECK (
    config_status IN (
      'awaiting_configuration',
      'configured_untested',
      'provider_error',
      'suspended',
      'verified_connection'
    )
  ),
  CONSTRAINT platform_provider_env_check CHECK (
    environment IN ('development', 'sandbox', 'production')
  ),
  CONSTRAINT platform_provider_approval_check CHECK (
    approval_status IN ('unapproved', 'recorded', 'rejected')
  ),
  CONSTRAINT platform_provider_technical_check CHECK (
    technical_status IN ('unverified', 'simulated', 'verified')
  ),
  CONSTRAINT platform_provider_activation_check CHECK (
    activation_status IN ('inactive', 'suspended')
  ),
  CONSTRAINT platform_provider_timeout_check CHECK (timeout_ms BETWEEN 1000 AND 120000),
  CONSTRAINT platform_provider_retry_check CHECK (retry_max BETWEEN 0 AND 10),
  CONSTRAINT platform_provider_rate_check CHECK (rate_limit_per_minute BETWEEN 1 AND 10000),
  CONSTRAINT platform_provider_name_check CHECK (
    length(trim(display_name)) BETWEEN 1 AND 120
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS platform_provider_one_central
  ON platform_provider_configs (kind)
  WHERE is_central = true AND kind <> 'education';

CREATE TABLE IF NOT EXISTS platform_provider_events (
  id UUID PRIMARY KEY,
  config_id UUID NOT NULL REFERENCES platform_provider_configs(id) ON DELETE CASCADE,
  actor_account_id UUID,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS platform_provider_test_runs (
  id UUID PRIMARY KEY,
  config_id UUID NOT NULL REFERENCES platform_provider_configs(id) ON DELETE CASCADE,
  actor_account_id UUID,
  outcome TEXT NOT NULL,
  detail TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_provider_test_outcome_check CHECK (
    outcome IN ('simulated', 'not_run', 'failed_closed')
  )
);

CREATE TABLE IF NOT EXISTS platform_provider_school_maps (
  id UUID PRIMARY KEY,
  config_id UUID NOT NULL REFERENCES platform_provider_configs(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  eligible BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID,
  UNIQUE (config_id, tenant_id)
);

INSERT INTO platform_provider_configs (
  id, kind, display_name, provider_type, endpoint_url, delivery_method,
  test_mode, config_status, global_enabled, is_central, is_sample,
  environment, notes, organisation_name, category
) VALUES
  (
    '11111111-1111-4111-8111-111111111111',
    'email',
    'SAMPLE — Email Provider Configuration',
    'synthetic',
    'https://example.invalid/email',
    'api',
    true, 'awaiting_configuration', false, true, true,
    'development',
    'Synthetic example. Not an approved email vendor. Does not send mail.',
    NULL, NULL
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    'sms',
    'SAMPLE — SMS Provider Configuration',
    'synthetic',
    'https://example.invalid/sms',
    'api',
    true, 'awaiting_configuration', false, true, true,
    'development',
    'Synthetic example. Not an approved SMS vendor. Does not send SMS.',
    NULL, NULL
  ),
  (
    '33333333-3333-4333-8333-333333333333',
    'whatsapp',
    'SAMPLE — WhatsApp Provider Configuration',
    'synthetic',
    'https://example.invalid/whatsapp',
    'api',
    true, 'awaiting_configuration', false, true, true,
    'development',
    'Synthetic example. Not an approved WhatsApp vendor. Numbers stay pending.',
    NULL, NULL
  ),
  (
    '44444444-4444-4444-8444-444444444444',
    'web_push',
    'SAMPLE — Web Push Configuration',
    'web_push',
    NULL,
    'vapid',
    true, 'awaiting_configuration', false, true, true,
    'development',
    'Synthetic example. Supply a VAPID public key and secret reference later. Not connected.',
    NULL, NULL
  ),
  (
    '55555555-5555-4555-8555-555555555555',
    'education',
    'SAMPLE — Examination Integration Registration',
    'synthetic',
    'https://example.invalid/education',
    NULL,
    true, 'awaiting_configuration', false, false, true,
    'development',
    'Synthetic registration only. No ministry or examination API is contacted.',
    'Example Examination Office',
    'examination'
  )
ON CONFLICT (id) DO NOTHING;
