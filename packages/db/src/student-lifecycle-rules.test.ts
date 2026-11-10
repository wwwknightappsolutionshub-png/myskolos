import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isGraduateEligibleGrade } from './student-lifecycle.js';

describe('student lifecycle rules', () => {
  it('allows graduate only for JSS3 / SSS3 codes or names', () => {
    assert.equal(isGraduateEligibleGrade('jss3'), true);
    assert.equal(isGraduateEligibleGrade('sss3'), true);
    assert.equal(isGraduateEligibleGrade('JSS3'), true);
    assert.equal(isGraduateEligibleGrade('jss 3', 'JSS 3'), true);
    assert.equal(isGraduateEligibleGrade('jss2'), false);
    assert.equal(isGraduateEligibleGrade('sss2', 'SSS 2'), false);
    assert.equal(isGraduateEligibleGrade('pri6'), false);
  });
});
