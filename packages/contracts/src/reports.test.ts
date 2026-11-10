import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AttendanceReportQuerySchema,
  EnrolmentReportQuerySchema,
  FeesReportQuerySchema,
  ResultsReportQuerySchema,
  StaffReportQuerySchema,
} from './reports.js';

test('report query schemas validate filters and reject bad dates', () => {
  assert.equal(
    EnrolmentReportQuerySchema.safeParse({ status: 'enrolled', limit: '25' }).success,
    true,
  );
  assert.equal(EnrolmentReportQuerySchema.safeParse({ status: 'completed' }).success, false);

  const att = AttendanceReportQuerySchema.safeParse({
    from: '2026-01-01',
    to: '2026-01-31',
  });
  assert.equal(att.success, true);
  assert.equal(
    AttendanceReportQuerySchema.safeParse({ from: '01-01-2026', to: '2026-01-02' }).success,
    false,
  );

  assert.equal(ResultsReportQuerySchema.safeParse({}).success, true);
  assert.equal(FeesReportQuerySchema.safeParse({ settlement: 'partial' }).success, true);
  assert.equal(FeesReportQuerySchema.safeParse({ settlement: 'risk' }).success, false);
  assert.equal(StaffReportQuerySchema.safeParse({ status: 'active', q: 'Ada' }).success, true);
});
