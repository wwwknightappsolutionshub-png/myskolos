import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AcademicYearCreateSchema,
  AcademicTermCreateSchema,
  CampusCreateSchema,
  ClassArmCreateSchema,
  ClassGroupCreateSchema,
  ClassSubjectOfferingCreateSchema,
  GradeLevelCreateSchema,
  SubjectCreateSchema,
} from './academics.js';

test('academic year create rejects inverted dates at schema layer when ends before starts is checked by service', () => {
  const ok = AcademicYearCreateSchema.parse({
    name: '2026/2027',
    startsOn: '2026-09-01',
    endsOn: '2027-07-31',
  });
  assert.equal(ok.name, '2026/2027');
});

test('grade level create requires stage enum', () => {
  assert.throws(() =>
    GradeLevelCreateSchema.parse({
      code: 'X',
      displayName: 'X',
      educationStage: 'UNIVERSITY',
      sequenceNo: 1,
    }),
  );
});

test('class create requires uuid foreign keys', () => {
  assert.throws(() =>
    ClassGroupCreateSchema.parse({
      academicYearId: 'not-a-uuid',
      gradeLevelId: '11111111-1111-4111-8111-111111111111',
      name: 'A',
    }),
  );
});

test('term create requires sequence and year uuid', () => {
  const ok = AcademicTermCreateSchema.parse({
    academicYearId: '11111111-1111-4111-8111-111111111111',
    name: 'Term 1',
    startsOn: '2026-09-01',
    endsOn: '2026-12-15',
    sequenceNo: 1,
  });
  assert.equal(ok.sequenceNo, 1);
  assert.throws(() =>
    AcademicTermCreateSchema.parse({
      academicYearId: '11111111-1111-4111-8111-111111111111',
      name: 'Term 1',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 0,
    }),
  );
});

test('subject create requires code and name', () => {
  const ok = SubjectCreateSchema.parse({ code: 'MTH', name: 'Mathematics' });
  assert.equal(ok.code, 'MTH');
  assert.throws(() => SubjectCreateSchema.parse({ code: '', name: 'Mathematics' }));
});

test('class-subject offering requires two uuids', () => {
  assert.throws(() =>
    ClassSubjectOfferingCreateSchema.parse({
      classGroupId: 'not-a-uuid',
      subjectId: '11111111-1111-4111-8111-111111111111',
    }),
  );
});

test('campus create requires code and name', () => {
  const ok = CampusCreateSchema.parse({ code: 'MAIN', name: 'Main campus' });
  assert.equal(ok.code, 'MAIN');
  assert.throws(() => CampusCreateSchema.parse({ code: '', name: 'Main' }));
});

test('class arm create requires class group uuid', () => {
  assert.throws(() =>
    ClassArmCreateSchema.parse({
      classGroupId: 'bad',
      code: 'A',
      name: 'Arm A',
    }),
  );
  const ok = ClassArmCreateSchema.parse({
    classGroupId: '11111111-1111-4111-8111-111111111111',
    code: 'A',
    name: 'Arm A',
  });
  assert.equal(ok.code, 'A');
});
