-- Wave 1: admissions waitlist, application document owner, student transfers, IMP-02 mapping.
-- No public self-registration. No portal auto-link on import (OD-14).

ALTER TABLE admission_applications DROP CONSTRAINT IF EXISTS admission_status_check;
ALTER TABLE admission_applications
  ADD CONSTRAINT admission_status_check
  CHECK (status IN (
    'received',
    'under_review',
    'waitlisted',
    'offered',
    'accepted',
    'rejected',
    'withdrawn',
    'enrolled'
  ));

ALTER TABLE student_profiles DROP CONSTRAINT IF EXISTS student_status_check;
ALTER TABLE student_profiles
  ADD CONSTRAINT student_status_check
  CHECK (status IN ('active', 'withdrawn', 'inactive', 'graduated', 'transferred'));

ALTER TABLE student_profiles
  ADD COLUMN IF NOT EXISTS transfer_on DATE,
  ADD COLUMN IF NOT EXISTS transfer_destination TEXT,
  ADD COLUMN IF NOT EXISTS transfer_reason TEXT;

ALTER TABLE student_lifecycle_events DROP CONSTRAINT IF EXISTS student_lifecycle_event_type_check;
ALTER TABLE student_lifecycle_events
  ADD CONSTRAINT student_lifecycle_event_type_check
  CHECK (event_type IN ('withdraw', 'graduate', 'promote', 'transfer_class', 'transfer_out'));

ALTER TABLE school_documents DROP CONSTRAINT IF EXISTS school_documents_owner_type_check;
ALTER TABLE school_documents
  ADD CONSTRAINT school_documents_owner_type_check
  CHECK (owner_type IN ('school', 'student', 'staff', 'guardian', 'application'));

ALTER TABLE school_documents DROP CONSTRAINT IF EXISTS school_documents_owner_consistency;
ALTER TABLE school_documents
  ADD CONSTRAINT school_documents_owner_consistency
  CHECK (
    (owner_type = 'school' AND owner_id IS NULL)
    OR (owner_type <> 'school' AND owner_id IS NOT NULL)
  );

ALTER TABLE import_jobs DROP CONSTRAINT IF EXISTS import_jobs_entity_check;
ALTER TABLE import_jobs
  ADD CONSTRAINT import_jobs_entity_check
  CHECK (entity_type IN ('students', 'guardians', 'teachers'));

ALTER TABLE import_jobs DROP CONSTRAINT IF EXISTS import_jobs_status_check;
ALTER TABLE import_jobs
  ADD CONSTRAINT import_jobs_status_check
  CHECK (status IN (
    'received', 'validating', 'mapping_required', 'validated', 'preview_ready',
    'committing', 'committed', 'rejected', 'failed'
  ));

ALTER TABLE import_jobs
  ADD COLUMN IF NOT EXISTS detected_headers TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS column_mapping JSONB;

ALTER TABLE import_job_rows
  ADD COLUMN IF NOT EXISTS result_record_id UUID;
