import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AssignmentPatchSchema,
  FormTeacherCreateSchema,
  StaffCreateSchema,
  StaffInviteCreateSchema,
  splitStaffFullName,
} from './assignments.js';

test('form-teacher create requires staff, class and start date', () => {
  const ok = FormTeacherCreateSchema.parse({
    staffProfileId: '11111111-1111-4111-8111-111111111111',
    classGroupId: '11111111-1111-4111-8111-111111111112',
    startsOn: '2026-09-01',
  });
  assert.equal(ok.startsOn, '2026-09-01');
  assert.throws(() =>
    FormTeacherCreateSchema.parse({
      staffProfileId: 'not-a-uuid',
      classGroupId: '11111111-1111-4111-8111-111111111112',
      startsOn: '2026-09-01',
    }),
  );
});

test('staff create requires names; assignment patch is allowlisted', () => {
  StaffCreateSchema.parse({ givenName: 'Ada', familyName: 'Teacher' });
  assert.throws(() => AssignmentPatchSchema.parse({ status: 'reactivated' }));
  assert.throws(() => AssignmentPatchSchema.parse({ extra: true }));
});

test('splitStaffFullName and direct invite payload', () => {
  assert.deepEqual(splitStaffFullName('Ada Okafor'), { givenName: 'Ada', familyName: 'Okafor' });
  assert.equal(splitStaffFullName('Ada').familyName, 'Ada');
  const direct = StaffInviteCreateSchema.parse({
    email: 'ada@school.ng',
    role: 'teacher',
    fullName: 'Ada Okafor',
    phoneWhatsapp: '+2348012345678',
    addressLine: '12 School Road, Lagos',
  });
  assert.equal(direct.fullName, 'Ada Okafor');
});
