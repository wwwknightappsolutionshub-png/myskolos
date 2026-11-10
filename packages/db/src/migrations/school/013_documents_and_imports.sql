-- DOC-01 private school documents + IMP-01 CSV student imports.
-- OD-25/OD-41 CSV size/row caps remain OPEN — engineering defaults are configurable in code.
-- Malware scanning is required before download; unavailable scanners fail closed.
-- OD-14: imports must not create portal accounts or forge guardian portal access.

ALTER TABLE identifier_sequences DROP CONSTRAINT IF EXISTS identifier_sequences_kind_check;
ALTER TABLE identifier_sequences ADD CONSTRAINT identifier_sequences_kind_check
  CHECK (kind IN (
    'application', 'student', 'staff', 'invoice', 'payment', 'receipt', 'payroll',
    'announcement', 'document', 'import'
  ));

CREATE TABLE IF NOT EXISTS school_documents (
  id UUID PRIMARY KEY,
  document_number TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  detected_mime TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  checksum_sha256 TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  owner_type TEXT NOT NULL,
  owner_id UUID,
  lifecycle TEXT NOT NULL DEFAULT 'quarantine',
  scan_status TEXT NOT NULL DEFAULT 'pending',
  scan_engine TEXT,
  scan_detail TEXT,
  rejection_reason TEXT,
  uploaded_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at TIMESTAMPTZ,
  rejected_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  CONSTRAINT school_documents_number_nonempty CHECK (length(trim(document_number)) > 0),
  CONSTRAINT school_documents_title_nonempty CHECK (length(trim(title)) > 0),
  CONSTRAINT school_documents_filename_nonempty CHECK (length(trim(original_filename)) > 0),
  CONSTRAINT school_documents_size_positive CHECK (byte_size > 0),
  CONSTRAINT school_documents_category_check CHECK (
    category IN ('general', 'student', 'staff', 'admission')
  ),
  CONSTRAINT school_documents_owner_type_check CHECK (
    owner_type IN ('school', 'student', 'staff', 'guardian')
  ),
  CONSTRAINT school_documents_lifecycle_check CHECK (
    lifecycle IN ('quarantine', 'accepted', 'rejected', 'archived')
  ),
  CONSTRAINT school_documents_scan_status_check CHECK (
    scan_status IN ('pending', 'clean', 'infected', 'failed', 'unavailable')
  ),
  CONSTRAINT school_documents_owner_consistency CHECK (
    (owner_type = 'school' AND owner_id IS NULL)
    OR (owner_type <> 'school' AND owner_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS school_documents_number_uidx
  ON school_documents (document_number);
CREATE UNIQUE INDEX IF NOT EXISTS school_documents_storage_key_uidx
  ON school_documents (storage_key);
CREATE INDEX IF NOT EXISTS school_documents_owner_idx
  ON school_documents (owner_type, owner_id);
CREATE INDEX IF NOT EXISTS school_documents_lifecycle_idx
  ON school_documents (lifecycle, scan_status);

CREATE TABLE IF NOT EXISTS import_jobs (
  id UUID PRIMARY KEY,
  import_number TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received',
  original_filename TEXT NOT NULL,
  detected_mime TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  checksum_sha256 TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES school_accounts(id) ON DELETE RESTRICT,
  row_count INTEGER NOT NULL DEFAULT 0,
  valid_count INTEGER NOT NULL DEFAULT 0,
  invalid_count INTEGER NOT NULL DEFAULT 0,
  created_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  commit_idempotency_key TEXT,
  error_summary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  validated_at TIMESTAMPTZ,
  committed_at TIMESTAMPTZ,
  CONSTRAINT import_jobs_number_nonempty CHECK (length(trim(import_number)) > 0),
  CONSTRAINT import_jobs_entity_check CHECK (entity_type IN ('students')),
  CONSTRAINT import_jobs_status_check CHECK (
    status IN (
      'received', 'validating', 'validated', 'preview_ready',
      'committing', 'committed', 'rejected', 'failed'
    )
  ),
  CONSTRAINT import_jobs_size_positive CHECK (byte_size > 0),
  CONSTRAINT import_jobs_counts_nonneg CHECK (
    row_count >= 0 AND valid_count >= 0 AND invalid_count >= 0
    AND created_count >= 0 AND skipped_count >= 0 AND failed_count >= 0
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS import_jobs_number_uidx ON import_jobs (import_number);
CREATE UNIQUE INDEX IF NOT EXISTS import_jobs_storage_key_uidx ON import_jobs (storage_key);
CREATE UNIQUE INDEX IF NOT EXISTS import_jobs_commit_idem_uidx
  ON import_jobs (commit_idempotency_key)
  WHERE commit_idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS import_jobs_status_idx ON import_jobs (status, created_at DESC);

CREATE TABLE IF NOT EXISTS import_job_rows (
  id UUID PRIMARY KEY,
  import_job_id UUID NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL,
  row_status TEXT NOT NULL,
  error_code TEXT,
  error_message TEXT,
  planned_action TEXT,
  preview_given_name TEXT,
  preview_family_name TEXT,
  preview_date_of_birth TEXT,
  preview_year_name TEXT,
  preview_class_code TEXT,
  result_student_id UUID REFERENCES student_profiles(id) ON DELETE SET NULL,
  CONSTRAINT import_job_rows_number_positive CHECK (row_number >= 1),
  CONSTRAINT import_job_rows_status_check CHECK (
    row_status IN ('valid', 'invalid', 'created', 'skipped', 'failed')
  ),
  CONSTRAINT import_job_rows_unique_row UNIQUE (import_job_id, row_number)
);

CREATE INDEX IF NOT EXISTS import_job_rows_job_idx
  ON import_job_rows (import_job_id, row_number);
