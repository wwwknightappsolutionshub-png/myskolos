-- Wave 5: tenant teardown must not be blocked by worker receipts (no pupil data).
ALTER TABLE worker_job_receipts
  DROP CONSTRAINT IF EXISTS worker_job_receipts_tenant_id_fkey;

ALTER TABLE worker_job_receipts
  ADD CONSTRAINT worker_job_receipts_tenant_id_fkey
  FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE;
