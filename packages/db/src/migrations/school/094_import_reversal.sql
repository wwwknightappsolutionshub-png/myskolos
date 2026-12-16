-- A committed student import can be reversed. Pupils stay in the database and are withdrawn.
-- Guardian and teacher imports are not reversible through this status.

ALTER TABLE import_jobs DROP CONSTRAINT IF EXISTS import_jobs_status_check;
ALTER TABLE import_jobs
  ADD CONSTRAINT import_jobs_status_check
  CHECK (status IN (
    'received', 'validating', 'mapping_required', 'validated', 'preview_ready',
    'committing', 'committed', 'rejected', 'failed', 'reversed'
  ));

ALTER TABLE import_job_rows DROP CONSTRAINT IF EXISTS import_job_rows_status_check;
ALTER TABLE import_job_rows
  ADD CONSTRAINT import_job_rows_status_check CHECK (
    row_status IN ('valid', 'invalid', 'created', 'skipped', 'failed', 'reversed')
  );
