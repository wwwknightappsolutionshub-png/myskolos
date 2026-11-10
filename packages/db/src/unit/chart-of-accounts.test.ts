import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TenantAccessError } from '../errors.js';
import { requireChartCode, requireChartType } from '../chart-of-accounts.js';

test('chart codes are 3–16 school-local identifiers', () => {
  assert.equal(requireChartCode('1000'), '1000');
  assert.equal(requireChartCode('4105'), '4105');
  assert.throws(
    () => requireChartCode('12'),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'CHART_CODE_INVALID',
  );
  assert.throws(
    () => requireChartCode('not a code!'),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'CHART_CODE_INVALID',
  );
});

test('chart types are the LOCAL-DEFAULT set only', () => {
  assert.equal(requireChartType('asset'), 'asset');
  assert.equal(requireChartType('income'), 'income');
  assert.throws(
    () => requireChartType('revenue'),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'CHART_TYPE_INVALID',
  );
});
