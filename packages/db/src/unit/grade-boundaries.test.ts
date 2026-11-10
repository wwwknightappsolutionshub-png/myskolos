import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_WAEC_GRADE_BANDS,
  validateGradeBands,
} from '../grade-boundaries.js';

test('default WAEC nine-point bands tile 0–100', () => {
  const result = validateGradeBands([...DEFAULT_WAEC_GRADE_BANDS]);
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.coversZeroToHundred, true);
});

test('rejects gap between bands', () => {
  const result = validateGradeBands([
    { gradeLabel: 'A', minScore: 60, maxScore: 100, remark: 'Pass' },
    { gradeLabel: 'F', minScore: 0, maxScore: 50, remark: 'Fail' },
  ]);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'GRADE_BANDS_GAP');
});

test('rejects overlapping bands', () => {
  const result = validateGradeBands([
    { gradeLabel: 'A', minScore: 50, maxScore: 100, remark: 'Pass' },
    { gradeLabel: 'F', minScore: 0, maxScore: 55, remark: 'Fail' },
  ]);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'GRADE_BANDS_OVERLAP');
});

test('rejects duplicate grade labels', () => {
  const result = validateGradeBands([
    { gradeLabel: 'A1', minScore: 50, maxScore: 100, remark: 'Pass' },
    { gradeLabel: 'a1', minScore: 0, maxScore: 49, remark: 'Fail' },
  ]);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'GRADE_LABEL_DUPLICATE');
});
