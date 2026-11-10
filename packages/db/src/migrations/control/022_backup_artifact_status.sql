-- Server-controlled backup evidence. A client cannot set verified.
-- Existing rows had no artifact evidence, so they become metadata_only and unverified.

ALTER TABLE platform_backup_sets
  ADD COLUMN IF NOT EXISTS artifact_status TEXT NOT NULL DEFAULT 'metadata_only',
  ADD COLUMN IF NOT EXISTS checksum_sha256 TEXT,
  ADD COLUMN IF NOT EXISTS artifact_bytes BIGINT,
  ADD COLUMN IF NOT EXISTS artifact_relpath TEXT,
  ADD COLUMN IF NOT EXISTS integrity_checked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS integrity_checked_by UUID,
  ADD COLUMN IF NOT EXISTS restore_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS restore_verified_by UUID,
  ADD COLUMN IF NOT EXISTS restore_target TEXT,
  ADD COLUMN IF NOT EXISTS restore_public_table_count INT;

UPDATE platform_backup_sets
SET verified = false,
    artifact_status = 'metadata_only'
WHERE checksum_sha256 IS NULL
   OR artifact_relpath IS NULL
   OR artifact_status IS NULL
   OR artifact_status = 'metadata_only';

ALTER TABLE platform_backup_sets
  DROP CONSTRAINT IF EXISTS platform_backup_sets_status_check;

ALTER TABLE platform_backup_sets
  ADD CONSTRAINT platform_backup_sets_status_check CHECK (
    artifact_status IN (
      'metadata_only',
      'created',
      'integrity_checked',
      'restore_verified',
      'integrity_failed',
      'restore_failed'
    )
  );

ALTER TABLE platform_backup_sets
  DROP CONSTRAINT IF EXISTS platform_backup_sets_verified_means_restore;

ALTER TABLE platform_backup_sets
  ADD CONSTRAINT platform_backup_sets_verified_means_restore CHECK (
    verified = false
    OR (
      artifact_status = 'restore_verified'
      AND checksum_sha256 IS NOT NULL
      AND artifact_relpath IS NOT NULL
      AND restore_target IS NOT NULL
      AND restore_verified_at IS NOT NULL
    )
  );
