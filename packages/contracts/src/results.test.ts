import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ResultCommentSchema,
  ResultDraftCreateSchema,
  ResultSupersedeSchema,
  TranscriptIssueSchema,
} from './results.js';

test('result draft create requires offering and term uuids', () => {
  const ok = ResultDraftCreateSchema.parse({
    classSubjectOfferingId: '11111111-1111-4111-8111-111111111111',
    academicTermId: '11111111-1111-4111-8111-111111111112',
  });
  assert.equal(ok.classSubjectOfferingId.startsWith('11111111'), true);
  assert.throws(() => ResultDraftCreateSchema.parse({ academicTermId: 'x' }));
});

test('supersede requires a reason', () => {
  assert.throws(() => ResultSupersedeSchema.parse({ reason: 'no' }));
  const ok = ResultSupersedeSchema.parse({ reason: 'Score was corrected after review' });
  assert.ok(ok.reason.length > 3);
});

test('transcript issue requires student and year', () => {
  const ok = TranscriptIssueSchema.parse({
    studentId: '11111111-1111-4111-8111-111111111111',
    academicYearId: '11111111-1111-4111-8111-111111111112',
  });
  assert.equal(ok.studentId.endsWith('111'), true);
  assert.throws(() => TranscriptIssueSchema.parse({ studentId: 'x' }));
});

test('result comment allows empty to clear', () => {
  assert.equal(ResultCommentSchema.parse({ commentText: '' }).commentText, '');
});
