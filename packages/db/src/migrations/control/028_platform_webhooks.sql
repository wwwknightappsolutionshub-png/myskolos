-- Outbound webhook registry (control plane). Payload meta only — no pupil rows.

CREATE TABLE IF NOT EXISTS platform_webhook_endpoints (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  target_url TEXT NOT NULL,
  event_types TEXT[] NOT NULL DEFAULT '{}',
  tenant_id UUID REFERENCES tenants(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'disabled',
  signing_secret_sealed TEXT,
  updated_by_platform_account_id UUID REFERENCES platform_accounts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_webhook_code_check CHECK (code ~ '^[a-z][a-z0-9_]{2,63}$'),
  CONSTRAINT platform_webhook_status_check CHECK (status IN ('enabled', 'disabled')),
  CONSTRAINT platform_webhook_label_check CHECK (length(trim(label)) BETWEEN 2 AND 120),
  CONSTRAINT platform_webhook_url_check CHECK (length(trim(target_url)) BETWEEN 8 AND 2048)
);

CREATE INDEX IF NOT EXISTS platform_webhook_endpoints_tenant_idx
  ON platform_webhook_endpoints (tenant_id, status);

CREATE TABLE IF NOT EXISTS platform_webhook_deliveries (
  id UUID PRIMARY KEY,
  endpoint_id UUID NOT NULL REFERENCES platform_webhook_endpoints(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  delivery_status TEXT NOT NULL,
  http_status INT,
  attempt INT NOT NULL DEFAULT 1,
  error_code TEXT NOT NULL DEFAULT '',
  payload_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_webhook_deliveries_status_check CHECK (
    delivery_status IN ('pending', 'success', 'failed', 'skipped_lab')
  ),
  CONSTRAINT platform_webhook_deliveries_event_check CHECK (length(trim(event_type)) BETWEEN 2 AND 80)
);

CREATE INDEX IF NOT EXISTS platform_webhook_deliveries_endpoint_idx
  ON platform_webhook_deliveries (endpoint_id, created_at DESC);