-- Phase 4: idempotent worker job receipts (control plane; no school pupil data)
CREATE TABLE IF NOT EXISTS worker_job_receipts (
  job_id TEXT PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id),
  job_type TEXT NOT NULL,
  outcome TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT worker_job_receipts_outcome_check CHECK (
    outcome IN ('applied', 'duplicate', 'failed')
  )
);

CREATE INDEX IF NOT EXISTS worker_job_receipts_tenant_idx
  ON worker_job_receipts (tenant_id, created_at DESC);
