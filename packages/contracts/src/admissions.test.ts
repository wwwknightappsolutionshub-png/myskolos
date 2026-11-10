import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ApplicationCreateSchema,
  ApplicationDecisionSchema,
  ApplicationPatchSchema,
  EnrolApplicationSchema,
} from './admissions.js';

test('application create requires guardian and year uuid', () => {
  const ok = ApplicationCreateSchema.parse({
    academicYearId: '11111111-1111-4111-8111-111111111111',
    givenName: 'Ada',
    familyName: 'Okeke',
    dateOfBirth: '2015-04-12',
    guardian: {
      givenName: 'Chidi',
      familyName: 'Okeke',
      relationship: 'father',
      email: 'chidi.okeke@example.test',
    },
  });
  assert.equal(ok.givenName, 'Ada');
  assert.throws(() =>
    ApplicationCreateSchema.parse({
      academicYearId: 'not-uuid',
      givenName: 'Ada',
      familyName: 'Okeke',
      dateOfBirth: '2015-04-12',
      guardian: { givenName: 'A', familyName: 'B', relationship: 'father' },
    }),
  );
});

test('application patch rejects status field (enrolment is a dedicated command)', () => {
  assert.throws(() => ApplicationPatchSchema.parse({ status: 'enrolled' }));
});

test('decision and enrol schemas', () => {
  assert.equal(ApplicationDecisionSchema.parse({ decision: 'offer' }).decision, 'offer');
  assert.throws(() => ApplicationDecisionSchema.parse({ decision: 'enroll' }));
  assert.throws(() => EnrolApplicationSchema.parse({ classGroupId: 'x' }));
});
