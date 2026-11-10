import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  RESULT_POLICY_APPROVAL,
  RESULT_POLICY_ID,
  RESULT_STATUSES,
  summarizeLines,
  weightedAssessmentTotal,
  type ResultAssessmentLine,
} from '../results.js';

test('result policy is an unapproved snapshot default, not an official grade formula', () => {
  assert.equal(RESULT_POLICY_ID, 'myskolos.snapshot.v1');
  assert.equal(RESULT_POLICY_APPROVAL, 'unapproved_engineering_default');
  assert.deepEqual([...RESULT_STATUSES], ['draft', 'finalized', 'published', 'superseded']);
});

test('missing scores stay distinct from zero and block completeness', () => {
  const lines: ResultAssessmentLine[] = [
    {
      assessmentId: 'a',
      title: 'Test',
      assessmentType: 'test',
      status: 'open',
      maxScore: 40,
      weight: null,
      score: 0,
      missing: false,
    },
    {
      assessmentId: 'b',
      title: 'Exam',
      assessmentType: 'exam',
      status: 'open',
      maxScore: 60,
      weight: null,
      score: null,
      missing: true,
    },
  ];
  const summary = summarizeLines(lines);
  assert.equal(summary.enteredCount, 1);
  assert.equal(summary.missingCount, 1);
  assert.equal(summary.completeness, 'incomplete');
  assert.equal(lines[0]?.score, 0);
  assert.equal(lines[1]?.score, null);
});

test('weighted assessment total uses explicit weights and ignores unweighted lines', () => {
  const none = weightedAssessmentTotal([
    {
      assessmentId: 'a',
      title: 'T',
      assessmentType: 'test',
      status: 'closed',
      maxScore: 40,
      weight: null,
      score: 40,
      missing: false,
    },
  ]);
  assert.equal(none.usedWeights, false);
  assert.equal(none.termTotal, null);

  const missing = weightedAssessmentTotal([
    {
      assessmentId: 'a',
      title: 'CA',
      assessmentType: 'test',
      status: 'closed',
      maxScore: 40,
      weight: 40,
      score: 32,
      missing: false,
    },
    {
      assessmentId: 'b',
      title: 'Exam',
      assessmentType: 'exam',
      status: 'closed',
      maxScore: 60,
      weight: 60,
      score: null,
      missing: true,
    },
  ]);
  assert.equal(missing.usedWeights, true);
  assert.equal(missing.termTotal, null);

  const complete = weightedAssessmentTotal([
    {
      assessmentId: 'a',
      title: 'CA',
      assessmentType: 'test',
      status: 'closed',
      maxScore: 40,
      weight: 40,
      score: 20,
      missing: false,
    },
    {
      assessmentId: 'b',
      title: 'Exam',
      assessmentType: 'exam',
      status: 'closed',
      maxScore: 60,
      weight: 60,
      score: 30,
      missing: false,
    },
  ]);
  assert.equal(complete.usedWeights, true);
  assert.equal(complete.termTotal, 50);
});
