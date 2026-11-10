import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AssessmentCreateSchema, AssessmentScoresSaveSchema } from './assessments.js';

test('assessment create requires offering, term, type and positive max score', () => {
  const ok = AssessmentCreateSchema.parse({
    classSubjectOfferingId: '11111111-1111-4111-8111-111111111111',
    academicTermId: '11111111-1111-4111-8111-111111111112',
    title: 'Mid-term test',
    assessmentType: 'test',
    maxScore: 40,
  });
  assert.equal(ok.maxScore, 40);
  assert.throws(() =>
    AssessmentCreateSchema.parse({
      classSubjectOfferingId: '11111111-1111-4111-8111-111111111111',
      academicTermId: '11111111-1111-4111-8111-111111111112',
      title: 'Bad',
      assessmentType: 'test',
      maxScore: 0,
    }),
  );
});

test('score save rejects empty records', () => {
  assert.throws(() => AssessmentScoresSaveSchema.parse({ records: [] }));
  const ok = AssessmentScoresSaveSchema.parse({
    records: [{ studentId: '11111111-1111-4111-8111-111111111113', score: 12.5 }],
  });
  assert.equal(ok.records[0]?.score, 12.5);
});
