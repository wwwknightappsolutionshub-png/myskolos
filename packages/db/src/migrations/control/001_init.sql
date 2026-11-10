-- Control-plane schema (platform metadata only; no school pupil records)

CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tenants (
  id UUID PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  lifecycle_state TEXT NOT NULL,
  primary_host TEXT NOT NULL UNIQUE,
  db_name TEXT NOT NULL UNIQUE,
  db_role TEXT NOT NULL,
  secret_ref TEXT NOT NULL,
  schema_version TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT tenants_lifecycle_check CHECK (
    lifecycle_state IN (
      'REQUESTED', 'VALIDATED', 'DB_CREATED', 'ROLE_CREATED', 'MIGRATIONS_APPLIED',
      'BASE_DATA_SEEDED', 'HEALTH_CHECKED', 'DOMAIN_READY', 'ACTIVE',
      'FAILED_RETRYABLE', 'FAILED_TERMINAL',
      'SUSPENDING', 'SUSPENDED', 'OFFBOARDING', 'EXPORT_READY',
      'RETENTION_HOLD', 'DELETION_PENDING', 'DELETED'
    )
  )
);

CREATE TABLE IF NOT EXISTS platform_accounts (
  id UUID PRIMARY KEY,
  email_normalized TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_accounts_status_check CHECK (status IN ('active', 'suspended'))
);

CREATE TABLE IF NOT EXISTS platform_sessions (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES platform_accounts(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support_grants (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  requester_platform_account_id UUID NOT NULL REFERENCES platform_accounts(id),
  approver_platform_account_id UUID REFERENCES platform_accounts(id),
  purpose TEXT NOT NULL,
  ticket_ref TEXT NOT NULL,
  scope_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  break_glass BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT support_grants_status_check CHECK (
    status IN ('pending', 'approved', 'denied', 'expired', 'revoked')
  ),
  CONSTRAINT support_grants_max_duration CHECK (expires_at <= starts_at + INTERVAL '60 minutes')
);

CREATE TABLE IF NOT EXISTS audit_events (
  id UUID PRIMARY KEY,
  actor_type TEXT NOT NULL,
  actor_id UUID,
  tenant_id UUID,
  action TEXT NOT NULL,
  outcome TEXT NOT NULL,
  correlation_id TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_events_tenant_idx ON audit_events (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS tenants_host_idx ON tenants (primary_host);
