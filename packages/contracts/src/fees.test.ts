import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FeeScheduleCreateSchema, InvoiceGenerateSchema, PaymentCreateSchema } from './fees.js';

const uuid = '11111111-1111-4111-8111-111111111111';

test('fee schedule create requires integer kobo and academic uuids', () => {
  const ok = FeeScheduleCreateSchema.parse({
    name: 'Term 1 fees',
    academicYearId: uuid,
    academicTermId: uuid,
    classGroupId: uuid,
    dueOn: '2026-10-31',
    items: [{ code: 'TUITION', description: 'Tuition', quantity: 1, unitPriceKobo: 15000000 }],
  });
  assert.equal(ok.items[0]?.unitPriceKobo, 15000000);
  assert.throws(() =>
    FeeScheduleCreateSchema.parse({
      name: 'x',
      academicYearId: uuid,
      academicTermId: uuid,
      classGroupId: uuid,
      dueOn: '2026-10-31',
      items: [{ code: 'T', description: 'T', quantity: 1, unitPriceKobo: 1.5 }],
    }),
  );
});

test('invoice generate and payment posting reject client totals', () => {
  InvoiceGenerateSchema.parse({ feeScheduleId: uuid });
  InvoiceGenerateSchema.parse({
    feeScheduleId: uuid,
    studentIds: [uuid],
    discounts: [{ studentId: uuid, kind: 'percent', value: 10, reason: 'Authorized reduction' }],
  });
  assert.throws(() =>
    InvoiceGenerateSchema.parse({
      feeScheduleId: uuid,
      discounts: [{ studentId: uuid, kind: 'percent', value: 0, reason: 'bad' }],
    }),
  );
  assert.throws(() => PaymentCreateSchema.parse({ studentId: uuid, amountKobo: 100 }));
  const pay = PaymentCreateSchema.parse({
    studentId: uuid,
    amountKobo: 5000,
    method: 'cash',
    paidOn: '2026-10-26',
    idempotencyKey: 'idem-key-01',
    allocations: [{ invoiceId: uuid, amountKobo: 5000 }],
  });
  assert.equal(pay.method, 'cash');
});
