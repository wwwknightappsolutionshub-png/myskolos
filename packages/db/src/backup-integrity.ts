/**
 * Local backup evidence. Status is server-controlled.
 * created = a file exists and its checksum was calculated here.
 * integrity_checked = that file was read again and the checksum matched.
 * restore_verified = that same file was restored into an isolated scratch database.
 * A checksum is not proof that the backup can be restored.
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import pg, { type Pool } from 'pg';
import { TenantAccessError } from './errors.js';
import { decryptBackupBytes } from './infrastructure-settings.js';
import { newId } from './migrate.js';

export const BACKUP_ARTIFACT_STATUSES = [
  'metadata_only',
  'created',
  'integrity_checked',
  'restore_verified',
  'integrity_failed',
  'restore_failed',
] as const;

export type BackupArtifactStatus = (typeof BACKUP_ARTIFACT_STATUSES)[number];

const CLIENT_PROOF_KEYS = [
  'verified',
  'checksum',
  'checksumSha256',
  'sha256',
  'artifactStatus',
  'status',
  'recoverable',
] as const;

export function assertNoClientBackupProof(body: Record<string, unknown>): void {
  for (const key of CLIENT_PROOF_KEYS) {
    if (Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined) {
      throw new TenantAccessError(
        'BACKUP_INVALID',
        'Backup status and checksums are calculated by the server',
      );
    }
  }
}

export function resolveArtifactPath(root: string, relPath: string): { full: string; rel: string } {
  const rel = String(relPath ?? '').trim().replace(/\\/g, '/');
  if (!rel || rel.includes('\0') || rel.includes('://')) {
    throw new TenantAccessError('BACKUP_INVALID', 'Artifact path required');
  }
  if (isAbsolute(relPath) || rel.startsWith('/') || /^[A-Za-z]:/.test(rel)) {
    throw new TenantAccessError('BACKUP_INVALID', 'Artifact path must stay under the local backup root');
  }
  const rootResolved = resolve(root);
  const full = resolve(rootResolved, rel);
  const back = relative(rootResolved, full);
  if (!back || back === '..' || back.startsWith(`..${sep}`) || back.split(sep).includes('..')) {
    throw new TenantAccessError('BACKUP_INVALID', 'Artifact path escapes the local backup root');
  }
  return { full, rel: back.split(sep).join('/') };
}

export function sha256File(filePath: string): Promise<string> {
  return new Promise((resolveHash, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolveHash(hash.digest('hex')));
  });
}

type BackupRow = {
  id: string;
  artifact_status: string;
  checksum_sha256: string | null;
  artifact_relpath: string | null;
  verified: boolean;
};

async function writeBackupAudit(
  pool: Pool,
  input: { actorId: string; action: string; outcome: string; meta: Record<string, unknown> },
): Promise<void> {
  await pool.query(
    `INSERT INTO audit_events (id, actor_type, actor_id, tenant_id, action, outcome, meta)
     VALUES ($1, 'platform', $2, NULL, $3, $4, $5::jsonb)`,
    [newId(), input.actorId, input.action, input.outcome, JSON.stringify(input.meta)],
  );
}

function requireActor(actorId: string): string {
  const id = String(actorId ?? '').trim();
  if (!id) throw new TenantAccessError('BACKUP_INVALID', 'Actor required');
  return id;
}

async function loadBackup(pool: Pool, id: string): Promise<BackupRow> {
  const result = await pool.query<BackupRow>(
    `SELECT id, artifact_status, checksum_sha256, artifact_relpath, verified
     FROM platform_backup_sets WHERE id = $1`,
    [id],
  );
  const row = result.rows[0];
  if (!row) throw new TenantAccessError('BACKUP_NOT_FOUND', 'Backup set not found');
  return row;
}

export async function attachBackupArtifact(
  pool: Pool,
  input: { actorId: string; backupId: string; backupRoot: string; relativePath: string },
): Promise<{ id: string; artifactStatus: BackupArtifactStatus; checksumSha256: string }> {
  const actorId = requireActor(input.actorId);
  const located = resolveArtifactPath(input.backupRoot, input.relativePath);
  if (!existsSync(located.full) || !statSync(located.full).isFile()) {
    throw new TenantAccessError('BACKUP_INVALID', 'Artifact file is missing');
  }
  const bytes = statSync(located.full).size;
  if (bytes <= 0) throw new TenantAccessError('BACKUP_INVALID', 'Artifact file is empty');
  const header = readFileSync(located.full).subarray(0, 4).toString();
  if (header !== 'MSBK') throw new TenantAccessError('BACKUP_INVALID', 'Plaintext backups are not accepted');
  const checksum = await sha256File(located.full);
  const row = await loadBackup(pool, input.backupId);
  if (row.artifact_status !== 'metadata_only') {
    throw new TenantAccessError('BACKUP_INVALID', 'An artifact can only be attached to a metadata row');
  }
  const updated = await pool.query(
    `UPDATE platform_backup_sets
     SET artifact_status = 'created',
         checksum_sha256 = $2,
         artifact_bytes = $3,
         artifact_relpath = $4,
         destination_kind = 'local_path',
         destination_ref = $4,
         verified = false,
         integrity_checked_at = NULL,
         integrity_checked_by = NULL,
         restore_verified_at = NULL,
         restore_verified_by = NULL,
         restore_target = NULL,
         restore_public_table_count = NULL
     WHERE id = $1 AND artifact_status = 'metadata_only'`,
    [row.id, checksum, bytes, located.rel],
  );
  if (!updated.rowCount) throw new TenantAccessError('BACKUP_INVALID', 'Artifact was not recorded');
  await writeBackupAudit(pool, {
    actorId,
    action: 'platform.backup.artifact_created',
    outcome: 'ok',
    meta: { id: row.id, bytes, artifactStatus: 'created' },
  });
  return { id: row.id, artifactStatus: 'created', checksumSha256: checksum };
}

export async function checkBackupIntegrity(
  pool: Pool,
  input: { actorId: string; backupId: string; backupRoot: string },
): Promise<{ id: string; artifactStatus: BackupArtifactStatus }> {
  const actorId = requireActor(input.actorId);
  const row = await loadBackup(pool, input.backupId);
  if (!row.artifact_relpath || !row.checksum_sha256 || row.artifact_status === 'metadata_only') {
    throw new TenantAccessError('BACKUP_INVALID', 'No server-recorded artifact to check');
  }
  if (row.artifact_status === 'restore_verified') {
    throw new TenantAccessError('BACKUP_INVALID', 'Restore evidence is already recorded');
  }
  const located = resolveArtifactPath(input.backupRoot, row.artifact_relpath);
  let status: BackupArtifactStatus = 'integrity_failed';
  if (existsSync(located.full) && statSync(located.full).isFile() && statSync(located.full).size > 0) {
    const actual = await sha256File(located.full);
    if (actual === row.checksum_sha256) status = 'integrity_checked';
  }
  await pool.query(
    `UPDATE platform_backup_sets
     SET artifact_status = $2,
         verified = false,
         integrity_checked_at = CASE WHEN $2 = 'integrity_checked' THEN now() ELSE NULL END,
         integrity_checked_by = CASE WHEN $2 = 'integrity_checked' THEN $3::uuid ELSE NULL END,
         restore_verified_at = NULL,
         restore_verified_by = NULL,
         restore_target = NULL,
         restore_public_table_count = NULL
     WHERE id = $1`,
    [row.id, status, actorId],
  );
  await writeBackupAudit(pool, {
    actorId,
    action: 'platform.backup.integrity_checked',
    outcome: status === 'integrity_checked' ? 'ok' : 'fail',
    meta: { id: row.id, artifactStatus: status },
  });
  if (status !== 'integrity_checked') {
    throw new TenantAccessError('BACKUP_INVALID', 'Artifact is missing or its checksum does not match');
  }
  return { id: row.id, artifactStatus: status };
}

function maintenanceUrl(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  url.pathname = '/postgres';
  return url.toString();
}

function quoteIdent(name: string): string {
  if (!/^[A-Za-z0-9_]+$/.test(name)) {
    throw new TenantAccessError('BACKUP_INVALID', 'Unsafe database name');
  }
  return `"${name}"`;
}

export function resolvePsqlBin(): string | null {
  const fromEnv = process.env.PSQL_PATH;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const names = ['psql.exe', 'psql'];
  const versions = ['17', '18', '16', '15'];
  for (const version of versions) {
    for (const name of names) {
      const candidate = `C:\\Program Files\\PostgreSQL\\${version}\\bin\\${name}`;
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function redact(text: string): string {
  return text.replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted]').slice(0, 500);
}

async function dropScratch(adminUrl: string, target: string): Promise<void> {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [target],
    );
    await client.query(`DROP DATABASE IF EXISTS ${quoteIdent(target)}`);
  } finally {
    await client.end();
  }
}

export async function verifyBackupByIsolatedRestore(
  pool: Pool,
  input: { actorId: string; backupId: string; backupRoot: string; adminDatabaseUrl: string },
): Promise<{ id: string; artifactStatus: BackupArtifactStatus; restoreTarget: string; publicTableCount: number }> {
  const actorId = requireActor(input.actorId);
  const row = await loadBackup(pool, input.backupId);
  if (row.artifact_status !== 'integrity_checked' || !row.artifact_relpath || !row.checksum_sha256) {
    throw new TenantAccessError(
      'BACKUP_INVALID',
      'Isolated restore requires a server integrity check first',
    );
  }
  const located = resolveArtifactPath(input.backupRoot, row.artifact_relpath);
  if (!existsSync(located.full)) {
    await pool.query(
      `UPDATE platform_backup_sets
       SET artifact_status = 'integrity_failed', verified = false
       WHERE id = $1`,
      [row.id],
    );
    throw new TenantAccessError('BACKUP_INVALID', 'Artifact is missing');
  }
  const again = await sha256File(located.full);
  if (again !== row.checksum_sha256) {
    await pool.query(
      `UPDATE platform_backup_sets
       SET artifact_status = 'integrity_failed', verified = false,
           restore_target = NULL, restore_verified_at = NULL, restore_verified_by = NULL
       WHERE id = $1`,
      [row.id],
    );
    await writeBackupAudit(pool, {
      actorId,
      action: 'platform.backup.restore_verified',
      outcome: 'fail',
      meta: { id: row.id, artifactStatus: 'integrity_failed' },
    });
    throw new TenantAccessError('BACKUP_INVALID', 'Artifact checksum changed before restore');
  }

  const psql = resolvePsqlBin();
  if (!psql) {
    throw new TenantAccessError('BACKUP_INVALID', 'psql is not available, so restore was not run');
  }

  const sealed = readFileSync(located.full);
  let plain: Buffer;
  try {
    plain = decryptBackupBytes(sealed, process.env.APP_ENCRYPTION_KEY ?? '');
  } catch {
    await pool.query(
      `UPDATE platform_backup_sets
       SET artifact_status = 'restore_failed', verified = false
       WHERE id = $1`,
      [row.id],
    );
    throw new TenantAccessError('BACKUP_INVALID', 'The encrypted backup could not be opened');
  }
  const plainDir = mkdtempSync(join(tmpdir(), 'myskolos-restore-'));
  const plainPath = join(plainDir, 'restore.sql');
  writeFileSync(plainPath, plain);
  const target = `myskolos_restore_test_${newId().replace(/-/g, '')}`;
  const adminUrl = maintenanceUrl(input.adminDatabaseUrl);
  const targetUrl = new URL(adminUrl);
  targetUrl.pathname = `/${target}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  let created = false;
  try {
    await admin.query(`CREATE DATABASE ${quoteIdent(target)}`);
    created = true;
    const restored = spawnSync(
      psql,
      ['--dbname', targetUrl.toString(), '-v', 'ON_ERROR_STOP=1', '-f', plainPath],
      { encoding: 'utf8', shell: false },
    );
    if (restored.status !== 0) {
      await pool.query(
        `UPDATE platform_backup_sets
         SET artifact_status = 'restore_failed', verified = false, restore_target = NULL,
             restore_verified_at = NULL, restore_verified_by = NULL, restore_public_table_count = NULL
         WHERE id = $1`,
        [row.id],
      );
      await writeBackupAudit(pool, {
        actorId,
        action: 'platform.backup.restore_verified',
        outcome: 'fail',
        meta: { id: row.id, artifactStatus: 'restore_failed' },
      });
      throw new TenantAccessError('BACKUP_INVALID', `Isolated restore failed: ${redact(restored.stderr || restored.stdout || 'psql error')}`);
    }
    const check = new pg.Client({ connectionString: targetUrl.toString() });
    await check.connect();
    let publicTableCount = 0;
    try {
      const counted = await check.query<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'`,
      );
      publicTableCount = Number(counted.rows[0]?.n ?? 0);
    } finally {
      await check.end();
    }
    if (publicTableCount < 1) {
      await pool.query(
        `UPDATE platform_backup_sets
         SET artifact_status = 'restore_failed', verified = false
         WHERE id = $1`,
        [row.id],
      );
      throw new TenantAccessError('BACKUP_INVALID', 'Restored database has no public tables');
    }
    await pool.query(
      `UPDATE platform_backup_sets
       SET artifact_status = 'restore_verified',
           verified = true,
           restore_target = $2,
           restore_public_table_count = $3,
           restore_verified_at = now(),
           restore_verified_by = $4
       WHERE id = $1 AND artifact_status = 'integrity_checked'`,
      [row.id, target, publicTableCount, actorId],
    );
    await writeBackupAudit(pool, {
      actorId,
      action: 'platform.backup.restore_verified',
      outcome: 'ok',
      meta: { id: row.id, artifactStatus: 'restore_verified', restoreTarget: target, publicTableCount },
    });
    return { id: row.id, artifactStatus: 'restore_verified', restoreTarget: target, publicTableCount };
  } finally {
    rmSync(plainDir, { recursive: true, force: true });
    await admin.end();
    if (created) {
      try {
        await dropScratch(adminUrl, target);
      } catch {
        /* scratch drop is best-effort; status was already decided */
      }
    }
  }
}
