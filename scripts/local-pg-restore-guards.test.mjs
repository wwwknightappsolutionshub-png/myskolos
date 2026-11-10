/**
 * Unit tests for isolated restore target safety (no database required).
 * Run: node --test scripts/local-pg-restore-guards.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSafeRestoreTarget,
  FORBIDDEN_RESTORE_TARGETS,
  RESTORE_TARGET_PREFIX,
} from './local-pg-restore-isolated.mjs';

test('accepts names with required prefix', () => {
  assert.equal(
    assertSafeRestoreTarget(`${RESTORE_TARGET_PREFIX}abc`),
    `${RESTORE_TARGET_PREFIX}abc`,
  );
});

test('rejects school_control and system databases', () => {
  for (const name of FORBIDDEN_RESTORE_TARGETS) {
    assert.throws(() => assertSafeRestoreTarget(name), /refusing restore/);
  }
});

test('rejects arbitrary school database names', () => {
  assert.throws(() => assertSafeRestoreTarget('tenant_school_a'), /must start with/);
  assert.throws(() => assertSafeRestoreTarget('school_tenant_demo'), /must start with/);
});

test('rejects invalid characters', () => {
  assert.throws(() => assertSafeRestoreTarget(`${RESTORE_TARGET_PREFIX}../x`), /invalid/);
  assert.throws(() => assertSafeRestoreTarget(`${RESTORE_TARGET_PREFIX}a-b`), /invalid/);
});
