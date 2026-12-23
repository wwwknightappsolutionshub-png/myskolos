import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import {
  buildTenantSecretRef,
  healInlineTenantSecretRef,
  isDemoSyntheticSeedEnv,
} from '../tenant-secret-ref.js';

const demoEnv = (dir: string): NodeJS.ProcessEnv => ({
  NODE_ENV: 'production',
  DEMO_VPS_SEED: '1',
  DEMO_SEED_SYNTHETIC_ACK: 'I_ACCEPT_SYNTHETIC_DEMO_ONLY',
  DEMO_CREDENTIALS_PATH: join(dir, 'credentials.json'),
});

test('isDemoSyntheticSeedEnv requires VPS flag and ack', () => {
  assert.equal(isDemoSyntheticSeedEnv({ DEMO_VPS_SEED: '1' }), false);
  assert.equal(
    isDemoSyntheticSeedEnv({
      DEMO_VPS_SEED: '1',
      DEMO_SEED_SYNTHETIC_ACK: 'I_ACCEPT_SYNTHETIC_DEMO_ONLY',
    }),
    true,
  );
});

test('buildTenantSecretRef uses password inline in non-production', () => {
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = 'development';
  try {
    const ref = buildTenantSecretRef('demo-a', 'secret-pass');
    assert.equal(ref, 'password:secret-pass');
  } finally {
    process.env.NODE_ENV = prev;
  }
});

test('buildTenantSecretRef writes file ref in production demo mode', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ms-tenant-secret-'));
  const saved = { ...process.env };
  try {
    Object.assign(process.env, demoEnv(dir));
    const ref = buildTenantSecretRef('demo-a', 'rotated-secret');
    assert.match(ref, /^file:/);
    const file = ref.slice('file:'.length);
    assert.equal(readFileSync(file, 'utf8'), 'rotated-secret');
  } finally {
    process.env = saved;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('healInlineTenantSecretRef upgrades password refs on production demo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ms-tenant-heal-'));
  const saved = { ...process.env };
  try {
    Object.assign(process.env, demoEnv(dir));
    const healed = healInlineTenantSecretRef('demo-b', 'password:legacy-inline');
    assert.ok(healed?.startsWith('file:'));
    const file = healed!.slice('file:'.length);
    assert.equal(readFileSync(file, 'utf8'), 'legacy-inline');
  } finally {
    process.env = saved;
    rmSync(dir, { recursive: true, force: true });
  }
});