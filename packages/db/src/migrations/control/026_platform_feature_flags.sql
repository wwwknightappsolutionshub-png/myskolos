-- Platform feature flags (control plane). Tenant overrides optional; audited changes.

CREATE TABLE IF NOT EXISTS platform_feature_flags (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  default_enabled BOOLEAN NOT NULL DEFAULT false,
  rollout_status TEXT NOT NULL DEFAULT 'lab',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_feature_flags_code_check CHECK (code ~ '^[a-z][a-z0-9_]{2,63}$'),
  CONSTRAINT platform_feature_flags_rollout_check CHECK (
    rollout_status IN ('off', 'lab', 'on')
  )
);

CREATE TABLE IF NOT EXISTS tenant_feature_flag_overrides (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  flag_id UUID NOT NULL REFERENCES platform_feature_flags(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  updated_by_platform_account_id UUID REFERENCES platform_accounts(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT tenant_feature_flag_overrides_unique UNIQUE (tenant_id, flag_id)
);

CREATE INDEX IF NOT EXISTS tenant_feature_flag_overrides_flag_idx
  ON tenant_feature_flag_overrides (flag_id, tenant_id);

INSERT INTO platform_feature_flags (id, code, label, description, default_enabled, rollout_status)
VALUES
  (
    'a1000001-0001-4000-8000-000000000001',
    'platform_tenant_broadcasts',
    'Platform → school broadcasts',
    'When off, POST /platform/messaging/broadcasts fails closed.',
    true,
    'on'
  ),
  (
    'a1000001-0001-4000-8000-000000000002',
    'platform_usage_rollups',
    'Tenant usage rollup jobs',
    'When off, usage refresh endpoints and rollup worker skip work.',
    true,
    'on'
  ),
  (
    'a1000001-0001-4000-8000-000000000003',
    'platform_mrr_dashboard',
    'MRR & revenue dashboard',
    'When off, GET /platform/cc/billing/mrr is denied.',
    true,
    'on'
  )
ON CONFLICT (code) DO NOTHING;