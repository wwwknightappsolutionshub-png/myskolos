import pg from 'pg';
import { loadEnv } from '@myskolos/contracts';
import { createLogger } from '@myskolos/observability';
import {
  TenantConnectionManager,
  TenantRegistry,
  applyMigrations,
  parsePgUrl,
} from '@myskolos/db';
import { recordWorkerHeartbeat } from '@myskolos/db';
import { processTrustedTenantJob, type TrustedWorkerJob } from './job-processor.js';
import { InProcessJobQueue } from './in-process-queue.js';

/**
 * Worker process (Phase 4):
 * - Re-resolves tenant from trusted control-plane registry
 * - Rejects DB overrides in job payloads
 * - Idempotent replay via worker_job_receipts
 * - In-process queue adapter (Target A; Redis/Bull not selected)
 */
async function main(): Promise<void> {
  const env = loadEnv(process.env);
  const log = createLogger('worker', env.LOG_LEVEL);
  const controlPool = new pg.Pool({
    connectionString: env.CONTROL_DATABASE_URL,
    max: env.CONTROL_DATABASE_POOL_MAX,
  });
  await applyMigrations(controlPool, 'control');
  await recordWorkerHeartbeat(controlPool, 'worker started');
  const registry = new TenantRegistry(controlPool);
  const { host, port } = parsePgUrl(env.CONTROL_DATABASE_URL);
  const connections = new TenantConnectionManager({
    poolCacheMax: env.TENANT_DATABASE_POOL_CACHE_MAX,
    maxPerTenant: env.TENANT_DATABASE_POOL_MAX_PER_TENANT,
    idleTimeoutMs: env.TENANT_DATABASE_POOL_IDLE_TIMEOUT_MS,
    connectionTimeoutMs: env.TENANT_DATABASE_ACQUIRE_TIMEOUT_MS,
    pgHost: host,
    pgPort: port,
  });

  const queue = new InProcessJobQueue();

  const processJob = async (job: TrustedWorkerJob) =>
    processTrustedTenantJob({ controlPool, registry, connections }, job);

  /** Enqueue + optional immediate drain for local/dev probes. */
  const enqueueJob = async (job: TrustedWorkerJob, drainNow = false) => {
    queue.enqueue(job);
    if (drainNow) return queue.drain(processJob);
    return [{ status: 'queued' as const, size: queue.size() }];
  };

  log.info(
    {
      queue: 'in_process',
      note: 'Redis/Bull shared queue not selected — Target A single-process residual',
    },
    'worker ready',
  );

  (globalThis as {
    __myskolosProcessJob?: typeof processJob;
    __myskolosEnqueueJob?: typeof enqueueJob;
    __myskolosDrainQueue?: () => Promise<unknown>;
  }).__myskolosProcessJob = processJob;
  (globalThis as { __myskolosEnqueueJob?: typeof enqueueJob }).__myskolosEnqueueJob = enqueueJob;
  (globalThis as { __myskolosDrainQueue?: () => Promise<unknown> }).__myskolosDrainQueue = () =>
    queue.drain(processJob);

  const shutdown = async () => {
    await connections.closeAll();
    await controlPool.end();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err: unknown) => {
  console.error(String(err));
  process.exit(1);
});
