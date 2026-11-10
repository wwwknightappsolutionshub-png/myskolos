import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TEACHING_SCHEME_LIBRARY_CAP,
  TEACHING_SCHEME_TEXT_MAX_CHARS,
  TEACHING_SCHEME_TXT_MAX_BYTES,
} from '../teaching-schemes.js';

test('teaching scheme library engineering defaults', () => {
  assert.equal(TEACHING_SCHEME_LIBRARY_CAP, 200);
  assert.ok(TEACHING_SCHEME_TEXT_MAX_CHARS >= 10_000);
  assert.equal(TEACHING_SCHEME_TXT_MAX_BYTES, 10 * 1024 * 1024);
});
