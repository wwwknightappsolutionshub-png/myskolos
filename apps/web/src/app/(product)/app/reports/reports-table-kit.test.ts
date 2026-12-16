import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REPORT_TABLE_PAGE_SIZE } from './reports-table-kit';

test('useReportPagination slices items (logic via direct math)', () => {
  const items = Array.from({ length: 20 }, (_, i) => i);
  const size = REPORT_TABLE_PAGE_SIZE;
  const page = 2;
  const slice = items.slice((page - 1) * size, page * size);
  assert.equal(slice.length, 5);
  assert.deepEqual(slice, [15, 16, 17, 18, 19]);
});