import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_GRADING_COMPONENTS,
  validateGradingComponents,
} from '../grading-scheme.js';

test('default CA1/CA2/Exam weights total 100', () => {
  const result = validateGradingComponents([...DEFAULT_GRADING_COMPONENTS]);
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.total, 100);
});

test('rejects weights that do not total 100', () => {
  const result = validateGradingComponents([
    { key: 'ca1', label: 'First CA', weight: 20 },
    { key: 'exam', label: 'Exam', weight: 50 },
  ]);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, 'GRADING_WEIGHT_TOTAL');
    assert.equal(result.total, 70);
  }
});

test('rejects duplicate keys', () => {
  const result = validateGradingComponents([
    { key: 'ca1', label: 'A', weight: 50 },
    { key: 'CA1', label: 'B', weight: 50 },
  ]);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'GRADING_KEY_DUPLICATE');
});
