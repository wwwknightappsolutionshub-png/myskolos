import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeTenantLifecycle } from './platform-tenant-metrics.js';

test('summarizeTenantLifecycle: two ACTIVE schools count as active, not zero', () => {
  const metrics = summarizeTenantLifecycle([
    { lifecycle_state: 'ACTIVE' },
    { lifecycle_state: 'ACTIVE' },
  ]);
  assert.equal(metrics.registered, 2);
  assert.equal(metrics.active, 2);
  assert.equal(metrics.pending, 0);
  assert.equal(metrics.other, 0);
});

test('summarizeTenantLifecycle: case-insensitive ACTIVE', () => {
  const metrics = summarizeTenantLifecycle([{ lifecycle_state: 'active' }]);
  assert.equal(metrics.active, 1);
  assert.equal(metrics.pending, 0);
});

test('summarizeTenantLifecycle: provisioning states are pending', () => {
  const metrics = summarizeTenantLifecycle([
    { lifecycle_state: 'REQUESTED' },
    { lifecycle_state: 'DOMAIN_READY' },
    { lifecycle_state: 'ACTIVE' },
  ]);
  assert.equal(metrics.registered, 3);
  assert.equal(metrics.pending, 2);
  assert.equal(metrics.active, 1);
});

test('summarizeTenantLifecycle: SUSPENDED is other, not active or pending', () => {
  const metrics = summarizeTenantLifecycle([
    { lifecycle_state: 'SUSPENDED' },
    { lifecycle_state: 'FAILED_RETRYABLE' },
  ]);
  assert.equal(metrics.registered, 2);
  assert.equal(metrics.active, 0);
  assert.equal(metrics.pending, 0);
  assert.equal(metrics.other, 2);
});

test('summarizeTenantLifecycle: empty registry', () => {
  const metrics = summarizeTenantLifecycle([]);
  assert.deepEqual(metrics, { registered: 0, active: 0, pending: 0, other: 0 });
});
