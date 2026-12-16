import type { Pool } from 'pg';

export type SchoolBackupStatusView = {
  headline: 'Connected' | 'Not connected';
  lastBackupAt: string | null;
  label: string | null;
  artifactStatus: string | null;
  verified: boolean;
  detail: string;
};

const GOOD_ARTIFACT = new Set(['created', 'integrity_checked', 'restore_verified']);

/** Read-only EX-13 view for school admin. No restore controls. */
export async function getSchoolTenantBackupStatus(
  controlPool: Pool,
  tenantId: string,
): Promise<SchoolBackupStatusView> {
  const row = await controlPool.query(
    `SELECT label, taken_at, verified, artifact_status
     FROM platform_backup_sets
     WHERE tenant_id = $1 AND scope = 'tenant_db'
     ORDER BY taken_at DESC
     LIMIT 1`,
    [tenantId],
  );
  if (!row.rows[0]) {
    return {
      headline: 'Not connected',
      lastBackupAt: null,
      label: null,
      artifactStatus: null,
      verified: false,
      detail: 'No school database backup is recorded yet.',
    };
  }
  const artifactStatus = row.rows[0].artifact_status == null ? null : String(row.rows[0].artifact_status);
  const takenAt = row.rows[0].taken_at ? new Date(String(row.rows[0].taken_at)).toISOString() : null;
  const connected = artifactStatus != null && GOOD_ARTIFACT.has(artifactStatus);
  return {
    headline: connected ? 'Connected' : 'Not connected',
    lastBackupAt: takenAt,
    label: String(row.rows[0].label ?? ''),
    artifactStatus,
    verified: Boolean(row.rows[0].verified),
    detail: connected
      ? 'Latest school database backup has artefact evidence on the platform.'
      : 'Latest backup is metadata only or failed integrity. Restore is platform-operated.',
  };
}