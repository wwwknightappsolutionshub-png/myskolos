import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AttendanceSaveSchema, SubjectAttendanceSaveSchema } from './attendance.js';

test('attendance save requires uuid class, date and enumerated status', () => {
  const ok = AttendanceSaveSchema.parse({
    classGroupId: '11111111-1111-4111-8111-111111111111',
    date: '2026-10-05',
    records: [{ studentId: '11111111-1111-4111-8111-111111111112', status: 'present' }],
  });
  assert.equal(ok.records[0]?.status, 'present');
  assert.throws(() =>
    AttendanceSaveSchema.parse({
      classGroupId: '11111111-1111-4111-8111-111111111111',
      date: '2026-10-05',
      records: [{ studentId: '11111111-1111-4111-8111-111111111112', status: 'half-day' }],
    }),
  );
});

test('subject-period save requires offering uuid, date and enumerated status', () => {
  const ok = SubjectAttendanceSaveSchema.parse({
    offeringId: '11111111-1111-4111-8111-111111111111',
    date: '2026-10-05',
    records: [{ studentId: '11111111-1111-4111-8111-111111111112', status: 'late' }],
  });
  assert.equal(ok.records[0]?.status, 'late');
});
