-- Owner-managed infrastructure settings. Secrets are sealed. External claims stay false
-- until a real check records them.

CREATE TABLE IF NOT EXISTS platform_infra_settings (
  key TEXT PRIMARY KEY,
  public_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  sealed_secret TEXT,
  status TEXT NOT NULL DEFAULT 'not_configured',
  status_detail TEXT NOT NULL DEFAULT '',
  previous_public_config JSONB,
  previous_sealed_secret TEXT,
  previous_status TEXT,
  dns_token_matched BOOLEAN NOT NULL DEFAULT false,
  endpoint_reachable BOOLEAN NOT NULL DEFAULT false,
  off_host_recovery_verified BOOLEAN NOT NULL DEFAULT false,
  external_delivery_verified BOOLEAN NOT NULL DEFAULT false,
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_infra_settings_key_check CHECK (
    key IN (
      'hosting',
      'dns',
      'backup_destination',
      'secrets_adapter',
      'monitoring',
      'network_egress'
    )
  ),
  CONSTRAINT platform_infra_settings_status_check CHECK (
    status IN (
      'not_configured',
      'awaiting_owner',
      'saved',
      'validation_failed',
      'connection_verified',
      'operational',
      'degraded',
      'disabled',
      'awaiting_external'
    )
  ),
  CONSTRAINT platform_infra_settings_no_unproven_claims CHECK (
    off_host_recovery_verified = false
    AND external_delivery_verified = false
  )
);

CREATE TABLE IF NOT EXISTS worker_heartbeats (
  id TEXT PRIMARY KEY,
  beat_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  queue_kind TEXT NOT NULL DEFAULT 'in_process',
  detail TEXT NOT NULL DEFAULT ''
);
