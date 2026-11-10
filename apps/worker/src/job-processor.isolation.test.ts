import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createTestEnv, destroyTestEnv, type TestEnv } from '@myskolos/db/test-utils';
import { InProcessJobQueue } from './in-process-queue.js';
import { processTrustedTenantJob } from './job-processor.js';

function loadDotEnv(): void {
  const candidates = [resolve(process.cwd(), '../../.env'), resolve(process.cwd(), '.env')];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf('=');
      if (i < 0) continue;
      const k = t.slice(0, i);
      const v = t.slice(i + 1);
      if (!(k in process.env)) process.env[k] = v;
    }
  }
}

let env: TestEnv;
const stamp = Date.now();

before(async () => {
  loadDotEnv();
  env = await createTestEnv();
});

after(async () => {
  if (env) await destroyTestEnv(env);
});

test('Wave 5: worker queue re-resolves tenant, rejects DB overrides, replays idempotently', {
  timeout: 120000,
}, async () => {
  const schoolA = await env.provisioner.provision({
    displayName: 'Wave5 Worker A',
    slug: `w5-a-${stamp}`,
    primaryHost: `w5-a-${stamp}.test.localhost`,
  });
  const schoolB = await env.provisioner.provision({
    displayName: 'Wave5 Worker B',
    slug: `w5-b-${stamp}`,
    primaryHost: `w5-b-${stamp}.test.localhost`,
  });
  const tenantA = await env.registry.getById(schoolA.id);
  const tenantB = await env.registry.getById(schoolB.id);
  assert.ok(tenantA && tenantB);

  const deps = {
    controlPool: env.controlPool,
    registry: env.registry,
    connections: env.connections,
  };

  const override = await processTrustedTenantJob(deps, {
    jobId: `w5-override-${stamp}`,
    tenantId: tenantA.id,
    type: 'ping',
    payload: { dbName: 'school_local_accept_b' },
  });
  assert.equal(override.status, 'failed');
  if (override.status === 'failed') assert.equal(override.code, 'JOB_DB_OVERRIDE');

  const pingA = await processTrustedTenantJob(deps, {
    jobId: `w5-a-${stamp}`,
    tenantId: tenantA.id,
    type: 'ping',
  });
  assert.equal(pingA.status, 'applied', JSON.stringify(pingA));
  const queue = new InProcessJobQueue();
  queue.enqueue({ jobId: `w5-b-${stamp}`, tenantId: tenantB.id, type: 'ping' });
  const drained = await queue.drain((job) => processTrustedTenantJob(deps, job));
  assert.equal(drained[0]?.status, 'applied', JSON.stringify(drained[0]));
  if (drained[0]?.status === 'applied') assert.equal(drained[0].tenantId, tenantB.id);

  const replay = await processTrustedTenantJob(deps, {
    jobId: `w5-a-${stamp}`,
    tenantId: tenantA.id,
    type: 'ping',
  });
  assert.equal(replay.status, 'duplicate');

  const mismatch = await processTrustedTenantJob(deps, {
    jobId: `w5-mismatch-${stamp}`,
    tenantId: tenantA.id,
    type: 'ping',
    payload: { tenantId: tenantB.id },
  });
  // Trusted job.tenantId overwrites payload.tenantId before assert — must still bind A.
  assert.equal(mismatch.status, 'applied');
  if (mismatch.status === 'applied') assert.equal(mismatch.tenantId, tenantA.id);
});
