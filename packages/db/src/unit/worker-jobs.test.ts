import assert from 'node:assert/strict';
import test from 'node:test';
import { TenantAccessError } from '../errors.js';
import { rejectJobDbOverrides } from '../worker-jobs.js';

test('rejectJobDbOverrides blocks connection selectors', () => {
  for (const key of ['databaseUrl', 'connectionString', 'dbName', 'db_name', 'database']) {
    assert.throws(
      () => rejectJobDbOverrides({ [key]: 'evil' }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'JOB_DB_OVERRIDE',
    );
  }
  assert.doesNotThrow(() => rejectJobDbOverrides({ tenantId: 'ok', purpose: 'ping' }));
});
