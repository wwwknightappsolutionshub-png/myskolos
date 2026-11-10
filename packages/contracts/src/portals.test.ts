import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  HomeworkCreateSchema,
  HomeworkPatchSchema,
  PortalExeatCreateSchema,
  PortalGuardianAccessSchema,
  PortalHomeworkCreateSchema,
  PortalLibraryRequestCreateSchema,
  PortalLibraryRequestPatchSchema,
  PortalLibraryTitleCreateSchema,
  PortalStudentAccessSchema,
} from './portals.js';

const uuid = '11111111-1111-4111-8111-111111111111';

test('portal access requires an existing record id and a school-local password', () => {
  PortalGuardianAccessSchema.parse({
    guardianId: uuid,
    email: 'parent@example.test',
    password: 'Portal-Pass-99',
    displayName: 'Parent A',
  });
  assert.throws(() =>
    PortalGuardianAccessSchema.parse({
      guardianId: uuid,
      email: 'parent@example.test',
      password: 'short',
      displayName: 'Parent A',
    }),
  );
  PortalStudentAccessSchema.parse({
    studentId: uuid,
    email: 'student@example.test',
    password: 'Portal-Pass-99',
    displayName: 'Student A',
  });
});

test('family exeat and library request payloads are strict', () => {
  PortalExeatCreateSchema.parse({ leaveOn: '2026-11-05', leaveAt: '14:30', comments: 'Clinic' });
  assert.throws(() => PortalExeatCreateSchema.parse({ leaveOn: '2026-11-05', leaveAt: '25:00' }));
  PortalLibraryRequestCreateSchema.parse({ title: 'Things Fall Apart' });
  PortalLibraryRequestPatchSchema.parse({ status: 'accepted' });
  assert.throws(() => PortalLibraryRequestPatchSchema.parse({ status: 'open' }));
  PortalLibraryTitleCreateSchema.parse({
    title: 'Things Fall Apart',
    author: 'Chinua Achebe',
    category: 'Fiction',
    subject: 'English',
    copies: ['ACC-001'],
  });
  assert.throws(() => PortalLibraryTitleCreateSchema.parse({ title: 'No copies' }));
});

test('staff homework create allows optional publish; portal create does not', () => {
  const classGroupId = uuid;
  HomeworkCreateSchema.parse({
    classGroupId,
    title: 'Read chapter 2',
    dueOn: '2026-11-14',
    publish: false,
  });
  assert.throws(() =>
    HomeworkCreateSchema.parse({ classGroupId, title: 'x', dueOn: '2026-11-14' }),
  );
  assert.throws(() =>
    PortalHomeworkCreateSchema.parse({
      classGroupId,
      title: 'Read chapter 2',
      dueOn: '2026-11-14',
      publish: false,
    }),
  );
  HomeworkPatchSchema.parse({ title: 'Read chapter 2 carefully' });
  assert.throws(() => HomeworkPatchSchema.parse({ dueOn: '14/11/2026' }));
});
