import type { Pool, PoolClient } from 'pg';
import { TenantAccessError } from './errors.js';

export type WorkerJobReceiptOutcome = 'applied' | 'duplicate' | 'failed';

/** Reject client/queue attempts to supply DB routing fields. */
export function rejectJobDbOverrides(payload: Record<string, unknown>): void {
  if (
    payload.databaseUrl != null ||
    payload.connectionString != null ||
    payload.dbName != null ||
    payload.db_name != null ||
    payload.CONTROL_DATABASE_URL != null ||
    payload.database != null
  ) {
    throw new TenantAccessError('JOB_DB_OVERRIDE', 'Job payload must not select a database');
  }
}

export async function findWorkerJobReceipt(
  client: Pool | PoolClient,
  jobId: string,
): Promise<{ jobId: string; tenantId: string; jobType: string; outcome: string } | null> {
  const r = await client.query(
    `SELECT job_id, tenant_id, job_type, outcome FROM worker_job_receipts WHERE job_id = $1`,
    [jobId],
  );
  if (!r.rowCount) return null;
  const row = r.rows[0] as Record<string, unknown>;
  return {
    jobId: String(row.job_id),
    tenantId: String(row.tenant_id),
    jobType: String(row.job_type),
    outcome: String(row.outcome),
  };
}

export async function insertWorkerJobReceipt(
  client: Pool | PoolClient,
  input: {
    jobId: string;
    tenantId: string;
    jobType: string;
    outcome: WorkerJobReceiptOutcome;
  },
): Promise<'inserted' | 'duplicate'> {
  const r = await client.query(
    `INSERT INTO worker_job_receipts (job_id, tenant_id, job_type, outcome)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (job_id) DO NOTHING
     RETURNING job_id`,
    [input.jobId, input.tenantId, input.jobType, input.outcome],
  );
  return r.rowCount ? 'inserted' : 'duplicate';
}
