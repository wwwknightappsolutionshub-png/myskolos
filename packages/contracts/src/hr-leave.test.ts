import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LeaveRequestCreateSchema, LeaveTypeCreateSchema } from './hr-leave.js';

const uuid = '11111111-1111-4111-8111-111111111111';

test('leave type and request payloads are strict', () => {
  LeaveTypeCreateSchema.parse({ code: 'ANNUAL', name: 'Annual', entitlementDaysPerYear: 10 });
  assert.throws(() =>
    LeaveTypeCreateSchema.parse({ code: 'ANNUAL', name: 'Annual', entitlementDaysPerYear: 10, extra: true }),
  );
  LeaveRequestCreateSchema.parse({
    leaveTypeId: uuid,
    startsOn: '2026-11-10',
    endsOn: '2026-11-12',
    reason: 'Family event',
  });
  assert.throws(() =>
    LeaveRequestCreateSchema.parse({
      leaveTypeId: uuid,
      startsOn: '10/11/2026',
      endsOn: '2026-11-12',
      reason: 'Family event',
    }),
  );
});
