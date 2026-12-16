-- ADR-017 / OD-13 B4: per-tenant usage aggregates on control plane (counts only; no PII).
-- Populated by rollup worker (F1.2); read by platform CC APIs (F1.3).

CREATE TABLE IF NOT EXISTS tenant_usage_rollups (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  students_count INT NOT NULL DEFAULT 0,
  teachers_count INT NOT NULL DEFAULT 0,
  guardians_count INT NOT NULL DEFAULT 0,
  staff_count INT NOT NULL DEFAULT 0,
  school_accounts_active INT NOT NULL DEFAULT 0,
  last_refreshed_at TIMESTAMPTZ,
  last_job_status TEXT NOT NULL DEFAULT 'pending',
  last_error_code TEXT NOT NULL DEFAULT '',
  rollup_version TEXT NOT NULL DEFAULT 'v1',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT tenant_usage_rollups_counts_nonneg CHECK (
    students_count >= 0
    AND teachers_count >= 0
    AND guardians_count >= 0
    AND staff_count >= 0
    AND school_accounts_active >= 0
  ),
  CONSTRAINT tenant_usage_rollups_job_status_check CHECK (
    last_job_status IN ('pending', 'running', 'success', 'failed', 'skipped')
  )
);

CREATE INDEX IF NOT EXISTS tenant_usage_rollups_refreshed_idx
  ON tenant_usage_rollups (last_refreshed_at DESC NULLS LAST);

CREATE TABLE IF NOT EXISTS tenant_usage_rollup_jobs (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  rollup_version TEXT NOT NULL DEFAULT 'v1',
  error_code TEXT NOT NULL DEFAULT '',
  students_count INT,
  teachers_count INT,
  guardians_count INT,
  staff_count INT,
  triggered_by TEXT NOT NULL DEFAULT 'scheduler',
  CONSTRAINT tenant_usage_rollup_jobs_status_check CHECK (
    status IN ('running', 'success', 'failed', 'skipped')
  )
);

CREATE INDEX IF NOT EXISTS tenant_usage_rollup_jobs_tenant_started_idx
  ON tenant_usage_rollup_jobs (tenant_id, started_at DESC);