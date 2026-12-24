import type { Pool } from 'pg';
import {
  TenantConnectionManager,
  TenantRegistry,
  TenantAccessError,
  rejectJobDbOverrides,
  findWorkerJobReceipt,
  insertWorkerJobReceipt,
  runTenantUsageRollupForTenant,
  type TenantRecord,
} from '@myskolos/db';

export type WorkerJobPayload = Record<string, unknown>;

export type TrustedWorkerJob = {
  /** Stable idempotency key — replays with the same id must not double-apply side effects. */
  jobId: string;
  tenantId: string;
  type: string;
  payload?: WorkerJobPayload;
};

export type ProcessJobResult =
  | { status: 'applied'; tenantId: string }
  | { status: 'duplicate'; tenantId: string }
  | { status: 'failed'; code: string; message: string };

export type JobHandler = (input: {
  tenant: TenantRecord;
  job: TrustedWorkerJob;
  client: import('pg').PoolClient;
}) => Promise<void>;

/**
 * Default handler: prove tenant DB connectivity only (Target A).
 * Real domain jobs replace this without weakening tenant re-resolution.
 */
export const pingTenantHandler: JobHandler = async ({ client }) => {
  await client.query('SELECT 1');
};

/**
 * Process a worker job with trusted tenant re-resolution and idempotent receipts.
 * Never accepts client/queue DB name, URL, or credential overrides.
 */
export async function processTrustedTenantJob(
  deps: {
    controlPool: Pool;
    registry: TenantRegistry;
    connections: TenantConnectionManager;
    handler?: JobHandler;
  },
  job: TrustedWorkerJob,
): Promise<ProcessJobResult> {
  const jobId = String(job.jobId ?? '').trim();
  const tenantId = String(job.tenantId ?? '').trim();
  const type = String(job.type ?? '').trim() || 'ping';
  const payload: WorkerJobPayload = { ...(job.payload ?? {}), tenantId };

  if (!jobId) {
    return { status: 'failed', code: 'JOB_ID_REQUIRED', message: 'jobId required' };
  }
  if (!tenantId) {
    return { status: 'failed', code: 'TENANT_REQUIRED', message: 'tenantId required' };
  }

  try {
    rejectJobDbOverrides(payload);
  } catch (err) {
    if (err instanceof TenantAccessError) {
      return { status: 'failed', code: err.code, message: err.message };
    }
    throw err;
  }

  const existing = await findWorkerJobReceipt(deps.controlPool, jobId);
  if (existing) {
    return { status: 'duplicate', tenantId: existing.tenantId };
  }

  const tenant = await deps.registry.getById(tenantId);
  if (!tenant || tenant.lifecycleState !== 'ACTIVE') {
    return { status: 'failed', code: 'TENANT_NOT_ACTIVE', message: 'tenant not active' };
  }

  try {
    deps.connections.assertTrustedJobTenant(tenant.id, payload);
  } catch (err) {
    if (err instanceof TenantAccessError) {
      return { status: 'failed', code: err.code, message: err.message };
    }
    throw err;
  }

  if (type === 'tenant_usage_rollup') {
    const rollup = await runTenantUsageRollupForTenant(deps.controlPool, deps.connections, tenant, {
      triggeredBy: String(payload.triggeredBy ?? 'worker'),
    });
    if (rollup.status === 'failed') {
      return {
        status: 'failed',
        code: rollup.errorCode ?? 'ROLLUP_FAILED',
        message: 'tenant usage rollup failed',
      };
    }
    if (rollup.status === 'skipped') {
      return {
        status: 'failed',
        code: rollup.errorCode ?? 'TENANT_NOT_ACTIVE',
        message: 'tenant not eligible for rollup',
      };
    }
  } else {
    const handler = deps.handler ?? pingTenantHandler;
    try {
      await deps.connections.withTenantClient(tenant, async (client) => {
        await handler({ tenant, job: { jobId, tenantId, type, payload }, client });
      });
    } catch (err) {
      // Do not write an idempotency receipt on failure — allow reviewed retry/replay.
      return {
        status: 'failed',
        code: 'JOB_HANDLER_FAILED',
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }

  const inserted = await insertWorkerJobReceipt(deps.controlPool, {
    jobId,
    tenantId: tenant.id,
    jobType: type,
    outcome: 'applied',
  });
  if (inserted === 'duplicate') {
    return { status: 'duplicate', tenantId: tenant.id };
  }
  return { status: 'applied', tenantId: tenant.id };
}
