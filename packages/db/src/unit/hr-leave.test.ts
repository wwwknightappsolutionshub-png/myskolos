import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TenantAccessError } from '../errors.js';
import { leaveInclusiveDays } from '../hr-leave.js';

test('leave days are inclusive calendar days', () => {
  assert.equal(leaveInclusiveDays('2026-11-07', '2026-11-07'), 1);
  assert.equal(leaveInclusiveDays('2026-11-07', '2026-11-09'), 3);
  assert.throws(
    () => leaveInclusiveDays('2026-11-10', '2026-11-09'),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'VALIDATION_ERROR',
  );
});
