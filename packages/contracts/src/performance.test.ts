import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PerformanceRecordingCategorySchema,
  PerformanceTermQuerySchema,
} from './performance.js';

test('recording completeness query accepts category and rejects unknown filters', () => {
  PerformanceTermQuerySchema.parse({ academicTermId: '11111111-1111-4111-8111-111111111111' });
  PerformanceTermQuerySchema.parse({
    academicTermId: '11111111-1111-4111-8111-111111111111',
    view: 'school',
    category: 'registers',
  });
  assert.equal(PerformanceRecordingCategorySchema.parse('report_cards'), 'report_cards');
  assert.throws(() => PerformanceTermQuerySchema.parse({ academicTermId: 'not-a-uuid' }));
  assert.throws(() =>
    PerformanceTermQuerySchema.parse({
      academicTermId: '11111111-1111-4111-8111-111111111111',
      category: 'debtor-risk',
    }),
  );
});
