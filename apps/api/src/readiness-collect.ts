import { access, constants, stat } from 'node:fs/promises';
import { connect as netConnect } from 'node:net';
import { resolve } from 'node:path';
import type { Pool } from 'pg';
import type { AppEnv } from '@myskolos/contracts';
import { TenantConnectionManager, readWorkerHeartbeat, type TenantRecord } from '@myskolos/db';
import {
  decideReadiness,
  probeFromError,
  withTimeout,
  type ReadinessCheck,
  type ReadinessReport,
} from './readiness.js';

const TIMEOUT_MS = 1500;

async function controlCheck(pool: Pool): Promise<ReadinessCheck> {
  try {
    await withTimeout(pool.query('SELECT 1'), TIMEOUT_MS);
    return { state: 'ok', required: true, detail: 'Control database accepted SELECT 1' };
  } catch (err) {
    return probeFromError(err, true);
  }
}

async function schoolCheck(
  pool: Pool,
  connections: TenantConnectionManager,
): Promise<ReadinessCheck> {
  try {
    const found = await withTimeout(
      pool.query<{
        id: string;
        slug: string;
        display_name: string;
        lifecycle_state: TenantRecord['lifecycleState'];
        primary_host: string;
        db_name: string;
        db_role: string;
        secret_ref: string;
        schema_version: string | null;
      }>(
        `SELECT id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref, schema_version
         FROM tenants
         WHERE lifecycle_state IN ('ACTIVE', 'MIGRATIONS_APPLIED')
         ORDER BY created_at
         LIMIT 3`,
      ),
      TIMEOUT_MS,
    );
    if (!found.rows.length) {
      return {
        state: 'disabled',
        required: false,
        detail: 'No registered school database to probe',
      };
    }
    for (const row of found.rows) {
      const tenant: TenantRecord = {
        id: String(row.id),
        slug: String(row.slug),
        displayName: String(row.display_name),
        lifecycleState: row.lifecycle_state,
        primaryHost: String(row.primary_host),
        dbName: String(row.db_name),
        dbRole: String(row.db_role),
        secretRef: String(row.secret_ref),
        schemaVersion: row.schema_version == null ? null : String(row.schema_version),
      };
      try {
        await withTimeout(
          connections.withTenantClient(tenant, (client) => client.query('SELECT 1')),
          TIMEOUT_MS,
        );
        return {
          state: 'ok',
          required: true,
          detail: 'A registered school database accepted SELECT 1. No school records were read.',
        };
      } catch {
        /* try another registered database before failing the probe */
      }
    }
    return {
      state: 'fail',
      required: true,
      detail: 'Registered school databases did not accept SELECT 1',
    };
  } catch (err) {
    return probeFromError(err, true);
  }
}

function tcpProbe(host: string, port: number): Promise<void> {
  return new Promise((resolveOk, reject) => {
    const socket = netConnect({ host, port });
    const done = (err?: Error) => {
      socket.removeAllListeners();
      socket.destroy();
      if (err) reject(err);
      else resolveOk();
    };
    socket.setTimeout(TIMEOUT_MS);
    socket.once('connect', () => done());
    socket.once('timeout', () => done(new Error('timeout')));
    socket.once('error', (err) => done(err));
  });
}

async function optionalTcp(label: string, host: string | undefined, port: number | undefined): Promise<ReadinessCheck> {
  if (!host || !port) {
    return { state: 'disabled', required: false, detail: `${label} is not configured` };
  }
  try {
    await tcpProbe(host, port);
    return { state: 'ok', required: false, detail: `${label} accepted a local connection` };
  } catch (err) {
    return { ...probeFromError(err, false), detail: `${label} could not be reached` };
  }
}

async function redisCheck(): Promise<ReadinessCheck> {
  const raw = process.env.REDIS_URL?.trim();
  if (!raw) return { state: 'disabled', required: false, detail: 'Redis is not selected for the worker' };
  let host = '127.0.0.1';
  let port = 6379;
  try {
    const url = new URL(raw);
    host = url.hostname || host;
    port = Number(url.port || 6379);
  } catch {
    return { state: 'unavailable', required: false, detail: 'Redis address could not be read' };
  }
  return optionalTcp('Redis', host, port);
}

async function objectStoreCheck(): Promise<ReadinessCheck> {
  const endpoint = process.env.OBJECT_STORAGE_ENDPOINT?.trim();
  if (!endpoint) {
    return { state: 'disabled', required: false, detail: 'Object storage endpoint is not configured' };
  }
  try {
    const url = new URL(endpoint);
    const health = new URL('/minio/health/live', url);
    const response = await withTimeout(fetch(health, { method: 'GET' }), TIMEOUT_MS);
    if (response.ok) {
      return { state: 'ok', required: false, detail: 'Object storage health endpoint responded' };
    }
    return { state: 'fail', required: false, detail: 'Object storage health endpoint rejected the probe' };
  } catch (err) {
    return { ...probeFromError(err, false), detail: 'Object storage health endpoint could not be reached' };
  }
}

async function fileStoreCheck(env: AppEnv): Promise<ReadinessCheck> {
  const root = resolve(env.PRIVATE_FILE_ROOT || '.data/private-files');
  try {
    const info = await stat(root);
    if (!info.isDirectory()) {
      return { state: 'fail', required: false, detail: 'Private file root is not a directory' };
    }
    await access(root, constants.R_OK);
    return { state: 'ok', required: false, detail: 'Private file root is present and readable' };
  } catch {
    return { state: 'unavailable', required: false, detail: 'Private file root is not available' };
  }
}

async function scannerCheck(env: AppEnv): Promise<ReadinessCheck> {
  if (env.FILE_SCANNER === 'unavailable' || env.FILE_SCANNER === 'test_fixture') {
    return {
      state: 'disabled',
      required: false,
      detail: 'Virus scanning is not an active local dependency',
    };
  }
  const host = env.CLAMAV_DAEMON_HOST || '127.0.0.1';
  const port = env.CLAMAV_DAEMON_PORT || 3310;
  try {
    await tcpProbe(host, port);
    return { state: 'ok', required: true, detail: 'Virus-scan daemon accepted a connection' };
  } catch (err) {
    return { ...probeFromError(err, true), detail: 'Virus-scan daemon could not be reached' };
  }
}

async function diskCheck(): Promise<ReadinessCheck> {
  try {
    const stats = await import('node:fs').then((fs) => fs.statfsSync(process.cwd()));
    const free = Number(stats.bavail) * Number(stats.bsize);
    if (!Number.isFinite(free)) {
      return { state: 'unavailable', required: false, detail: 'Free disk space could not be read' };
    }
    if (free < 50 * 1024 * 1024) {
      return { state: 'fail', required: false, detail: 'Free disk space is below 50 MB' };
    }
    return { state: 'ok', required: false, detail: 'Local disk has at least 50 MB free' };
  } catch {
    return { state: 'unavailable', required: false, detail: 'Local disk space could not be read' };
  }
}

async function workerCheck(pool: Pool): Promise<ReadinessCheck> {
  try {
    const beat = await readWorkerHeartbeat(pool);
    if (beat.state === 'ok') {
      return { state: 'ok', required: false, detail: 'A worker heartbeat was recorded in the last two minutes.' };
    }
    return {
      state: 'unavailable',
      required: false,
      detail: 'No recent worker heartbeat. The worker is not reported as running.',
    };
  } catch {
    return { state: 'unavailable', required: false, detail: 'Worker heartbeat could not be read.' };
  }
}

export async function collectReadiness(
  env: AppEnv,
  controlPool: Pool,
  connections: TenantConnectionManager,
): Promise<ReadinessReport> {
  const checks = {
    controlDatabase: await controlCheck(controlPool),
    schoolDatabase: await schoolCheck(controlPool, connections),
    redis: await redisCheck(),
    objectStorage: await objectStoreCheck(),
    privateFiles: await fileStoreCheck(env),
    virusScanner: await scannerCheck(env),
    worker: await workerCheck(controlPool),
    localDisk: await diskCheck(),
  };
  return decideReadiness(checks);
}
