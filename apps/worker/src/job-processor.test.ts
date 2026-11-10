import assert from 'node:assert/strict';
import test from 'node:test';
import { TenantAccessError } from '@myskolos/db';
import { processTrustedTenantJob, type TrustedWorkerJob } from './job-processor.js';

function makeDeps(overrides: {
  receipt?: { jobId: string; tenantId: string; jobType: string; outcome: string } | null;
  tenant?: { id: string; lifecycleState: string } | null;
  assertThrows?: TenantAccessError | null;
  handlerFail?: boolean;
  insertResult?: 'inserted' | 'duplicate';
}) {
  const receipts = new Map<string, { jobId: string; tenantId: string; jobType: string; outcome: string }>();
  if (overrides.receipt) receipts.set(overrides.receipt.jobId, overrides.receipt);

  const controlPool = {
    query: async (sql: string, params?: unknown[]) => {
      if (String(sql).includes('FROM worker_job_receipts')) {
        const id = String(params?.[0] ?? '');
        const row = receipts.get(id);
        return row
          ? {
              rowCount: 1,
              rows: [
                {
                  job_id: row.jobId,
                  tenant_id: row.tenantId,
                  job_type: row.jobType,
                  outcome: row.outcome,
                },
              ],
            }
          : { rowCount: 0, rows: [] };
      }
      if (String(sql).includes('INSERT INTO worker_job_receipts')) {
        const jobId = String(params?.[0]);
        if (receipts.has(jobId) || overrides.insertResult === 'duplicate') {
          return { rowCount: 0, rows: [] };
        }
        receipts.set(jobId, {
          jobId,
          tenantId: String(params?.[1]),
          jobType: String(params?.[2]),
          outcome: String(params?.[3]),
        });
        return { rowCount: 1, rows: [{ job_id: jobId }] };
      }
      return { rowCount: 0, rows: [] };
    },
  };

  return {
    controlPool: controlPool as never,
    registry: {
      getById: async (id: string) => {
        if (overrides.tenant === null) return null;
        const t = overrides.tenant ?? { id, lifecycleState: 'ACTIVE' };
        if (t.id !== id && overrides.tenant) return null;
        return {
          id: t.id,
          slug: 't',
          displayName: 'T',
          lifecycleState: t.lifecycleState,
          primaryHost: 't.localhost',
          dbName: 'school_t',
          dbRole: 'role_t',
          secretRef: 'env:X',
          schemaVersion: null,
        };
      },
    } as never,
    connections: {
      assertTrustedJobTenant: (expected: string, payload: Record<string, unknown>) => {
        if (overrides.assertThrows) throw overrides.assertThrows;
        if (payload.tenantId && String(payload.tenantId) !== expected) {
          throw new TenantAccessError('JOB_TENANT_MISMATCH', 'mismatch');
        }
      },
      withTenantClient: async (
        _tenant: unknown,
        fn: (client: { query: (s: string) => Promise<unknown> }) => Promise<unknown>,
      ) => {
        if (overrides.handlerFail) throw new Error('handler boom');
        return fn({ query: async () => ({ rows: [{ '?column?': 1 }] }) });
      },
    } as never,
  };
}

test('processTrustedTenantJob rejects DB override without touching tenant DB', async () => {
  const deps = makeDeps({});
  const job: TrustedWorkerJob = {
    jobId: 'j1',
    tenantId: 'ten-1',
    type: 'ping',
    payload: { databaseUrl: 'postgres://evil/evil' },
  };
  const result = await processTrustedTenantJob(deps, job);
  assert.equal(result.status, 'failed');
  if (result.status === 'failed') assert.equal(result.code, 'JOB_DB_OVERRIDE');
});

test('processTrustedTenantJob returns duplicate on receipt hit', async () => {
  const deps = makeDeps({
    receipt: { jobId: 'j2', tenantId: 'ten-1', jobType: 'ping', outcome: 'applied' },
  });
  const result = await processTrustedTenantJob(deps, {
    jobId: 'j2',
    tenantId: 'ten-1',
    type: 'ping',
  });
  assert.equal(result.status, 'duplicate');
});

test('processTrustedTenantJob applies once for active tenant', async () => {
  const deps = makeDeps({ tenant: { id: 'ten-1', lifecycleState: 'ACTIVE' } });
  const first = await processTrustedTenantJob(deps, {
    jobId: 'j3',
    tenantId: 'ten-1',
    type: 'ping',
  });
  assert.equal(first.status, 'applied');
  const second = await processTrustedTenantJob(deps, {
    jobId: 'j3',
    tenantId: 'ten-1',
    type: 'ping',
  });
  assert.equal(second.status, 'duplicate');
});

test('processTrustedTenantJob fails closed for inactive tenant', async () => {
  const deps = makeDeps({ tenant: { id: 'ten-1', lifecycleState: 'SUSPENDED' } });
  const result = await processTrustedTenantJob(deps, {
    jobId: 'j4',
    tenantId: 'ten-1',
    type: 'ping',
  });
  assert.equal(result.status, 'failed');
  if (result.status === 'failed') assert.equal(result.code, 'TENANT_NOT_ACTIVE');
});
