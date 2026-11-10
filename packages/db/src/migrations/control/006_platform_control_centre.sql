-- Platform Owner Control Centre administrative persistence (control plane only).
-- No pupil/guardian content. Restore/delete/payment execution remain application-restricted.

CREATE TABLE IF NOT EXISTS platform_plans (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  monthly_price_minor BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'NGN',
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_plans_price_nonneg CHECK (monthly_price_minor >= 0)
);

CREATE TABLE IF NOT EXISTS tenant_entitlements (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan_id UUID NOT NULL REFERENCES platform_plans(id),
  status TEXT NOT NULL DEFAULT 'active',
  seats_limit INT,
  notes TEXT NOT NULL DEFAULT '',
  starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ,
  created_by_platform_account_id UUID REFERENCES platform_accounts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT tenant_entitlements_status_check CHECK (
    status IN ('active', 'paused', 'cancelled', 'trial')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS tenant_entitlements_one_active_idx
  ON tenant_entitlements (tenant_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS platform_subscription_records (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan_id UUID REFERENCES platform_plans(id),
  period_label TEXT NOT NULL,
  amount_minor BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'NGN',
  status TEXT NOT NULL DEFAULT 'draft',
  notes TEXT NOT NULL DEFAULT '',
  created_by_platform_account_id UUID REFERENCES platform_accounts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_subscription_records_status_check CHECK (
    status IN ('draft', 'issued', 'paid_manual', 'void', 'overdue')
  ),
  CONSTRAINT platform_subscription_records_amount_nonneg CHECK (amount_minor >= 0)
);

CREATE TABLE IF NOT EXISTS platform_backup_sets (
  id UUID PRIMARY KEY,
  scope TEXT NOT NULL,
  tenant_id UUID REFERENCES tenants(id) ON DELETE SET NULL,
  label TEXT NOT NULL,
  taken_at TIMESTAMPTZ NOT NULL,
  bytes_estimate BIGINT,
  destination_kind TEXT NOT NULL DEFAULT 'lab_metadata',
  destination_ref TEXT NOT NULL DEFAULT '',
  verified BOOLEAN NOT NULL DEFAULT false,
  notes TEXT NOT NULL DEFAULT '',
  created_by_platform_account_id UUID REFERENCES platform_accounts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_backup_sets_scope_check CHECK (
    scope IN ('control_plane', 'tenant_db', 'private_objects', 'bundle')
  ),
  CONSTRAINT platform_backup_sets_dest_check CHECK (
    destination_kind IN ('lab_metadata', 'local_path', 'object_store_pending')
  )
);

CREATE TABLE IF NOT EXISTS platform_restore_drills (
  id UUID PRIMARY KEY,
  backup_set_id UUID REFERENCES platform_backup_sets(id) ON DELETE SET NULL,
  drilled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  result TEXT NOT NULL,
  rpo_minutes INT,
  rto_minutes INT,
  notes TEXT NOT NULL DEFAULT '',
  recorded_by_platform_account_id UUID REFERENCES platform_accounts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_restore_drills_result_check CHECK (
    result IN ('pass', 'partial', 'fail', 'not_run')
  )
);

CREATE TABLE IF NOT EXISTS platform_data_lifecycle_requests (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  request_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested',
  reason TEXT NOT NULL,
  evidence_ref TEXT NOT NULL DEFAULT '',
  requested_by_platform_account_id UUID NOT NULL REFERENCES platform_accounts(id),
  decided_by_platform_account_id UUID REFERENCES platform_accounts(id),
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_dlr_type_check CHECK (
    request_type IN ('export', 'deletion', 'offboarding')
  ),
  CONSTRAINT platform_dlr_status_check CHECK (
    status IN (
      'requested', 'approved', 'rejected', 'in_progress', 'completed', 'blocked_pending_safeguards'
    )
  )
);

CREATE TABLE IF NOT EXISTS platform_privacy_records (
  id UUID PRIMARY KEY,
  title TEXT NOT NULL,
  record_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  jurisdiction TEXT NOT NULL DEFAULT '',
  evidence_ref TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  owner_role TEXT NOT NULL DEFAULT 'owner',
  created_by_platform_account_id UUID REFERENCES platform_accounts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_privacy_type_check CHECK (
    record_type IN (
      'residency', 'privacy_assessment', 'dpa', 'retention_policy', 'incident', 'open_decision'
    )
  ),
  CONSTRAINT platform_privacy_status_check CHECK (
    status IN ('open', 'in_review', 'approved', 'rejected', 'deferred')
  )
);

CREATE TABLE IF NOT EXISTS platform_config_entries (
  key TEXT PRIMARY KEY,
  value_public TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  updated_by_platform_account_id UUID REFERENCES platform_accounts(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_config_key_format CHECK (key ~ '^[a-z][a-z0-9_.-]{1,120}$')
);

CREATE TABLE IF NOT EXISTS platform_incidents (
  id UUID PRIMARY KEY,
  title TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'open',
  owner_label TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  opened_by_platform_account_id UUID REFERENCES platform_accounts(id),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_incidents_severity_check CHECK (
    severity IN ('low', 'medium', 'high', 'critical')
  ),
  CONSTRAINT platform_incidents_status_check CHECK (
    status IN ('open', 'investigating', 'mitigated', 'closed')
  )
);

CREATE TABLE IF NOT EXISTS platform_release_records (
  id UUID PRIMARY KEY,
  version_label TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'local',
  notes TEXT NOT NULL DEFAULT '',
  acceptance_ref TEXT NOT NULL DEFAULT '',
  recorded_by_platform_account_id UUID REFERENCES platform_accounts(id),
  released_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_release_channel_check CHECK (
    channel IN ('local', 'staging', 'production_pending')
  )
);

CREATE TABLE IF NOT EXISTS platform_operator_preferences (
  account_id UUID PRIMARY KEY REFERENCES platform_accounts(id) ON DELETE CASCADE,
  notify_email BOOLEAN NOT NULL DEFAULT true,
  notify_security BOOLEAN NOT NULL DEFAULT true,
  notify_billing BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS platform_module_catalogue (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  pilot_posture TEXT NOT NULL,
  available BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS platform_backup_sets_taken_idx ON platform_backup_sets (taken_at DESC);
CREATE INDEX IF NOT EXISTS platform_dlr_tenant_idx ON platform_data_lifecycle_requests (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS platform_incidents_status_idx ON platform_incidents (status, opened_at DESC);
CREATE INDEX IF NOT EXISTS audit_events_action_created_idx ON audit_events (action, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_events_created_idx ON audit_events (created_at DESC);

INSERT INTO platform_module_catalogue (id, name, pilot_posture, available) VALUES
  ('identity', 'Identity & MFA', 'P0 connected', true),
  ('tenancy', 'Tenancy & isolation', 'P0 connected', true),
  ('grants', 'Support grants / break-glass', 'P0 connected', true),
  ('email', 'Transactional email', 'P0 connected (lab)', true),
  ('academics', 'Academics (school app)', 'P0 school-scoped', true),
  ('fees', 'Fees (school app)', 'P0 school-scoped; SoD deferred', true),
  ('payments', 'Payment gateway', 'P1 deferred', false),
  ('ai', 'AI features', 'P1 deferred', false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO platform_plans (id, code, name, description, monthly_price_minor, currency, active)
VALUES
  ('a1000000-0000-4000-8000-000000000001', 'pilot', 'Pilot', 'Target A synthetic pilot plan — no live billing', 0, 'NGN', true),
  ('a1000000-0000-4000-8000-000000000002', 'standard', 'Standard', 'Placeholder commercial plan (payment execution restricted)', 0, 'NGN', true)
ON CONFLICT (code) DO NOTHING;
