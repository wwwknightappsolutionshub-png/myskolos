import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contrastRatio } from './wcag-contrast.js';

test('brand ink on paper and navy on white meet WCAG 2.2 AA for normal text', () => {
  assert.ok(contrastRatio('#102A43', '#F4F8FB') >= 4.5);
  assert.ok(contrastRatio('#102A43', '#FFFFFF') >= 4.5);
  assert.ok(contrastRatio('#FFFFFF', '#00203F') >= 4.5);
  assert.ok(contrastRatio('#9B1C1C', '#FFFFFF') >= 4.5);
});
