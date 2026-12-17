import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
  createAcademicTerm,
  createAcademicYearRecord,
  createClassGroup,
  createGradeLevel,
} from '../academics.js';
import { createStudentDirect } from '../admissions.js';
import {
  createFeeSchedule,
  generateInvoices,
  getInvoice,
  recordManualPayment,
  setFeeScheduleStatus,
  voidInvoice,
} from '../fees.js';
import {
  getFeePaymentRecordRoles,
  saveFeePaymentRecordRoles,
} from '../fee-sod.js';
import { TenantAccessError } from '../errors.js';
import { createSchoolAccount } from '../school-auth.js';
import { createTestEnv, destroyTestEnv, type TestEnv } from './test-harness.js';

let env: TestEnv;

before(async () => {
  env = await createTestEnv();
});

after(async () => {
  if (env) await destroyTestEnv(env);
});

test('PRODUCT-SPEC §5 fee SoD: finance creates invoices; matrix gates payments; admin voids', async () => {
  const stamp = Date.now();
  const school = await env.provisioner.provision({
    displayName: `SoD School ${stamp}`,
    slug: `sod-${stamp}`,
    primaryHost: `sod-${stamp}.test.localhost`,
  });

  const admin = await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `admin.sod.${stamp}@example.test`,
      password: 'Correct-Horse-Admin-99!',
      displayName: 'Admin SoD',
      roleId: 'school_admin',
    }),
  );
  const bursar = await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `bursar.sod.${stamp}@example.test`,
      password: 'Correct-Horse-Bursar-99!',
      displayName: 'Bursar SoD',
      roleId: 'bursar',
    }),
  );

  const ctx = await env.connections.withTenantClient(school, async (client) => {
    const year = await createAcademicYearRecord(client, admin.id, {
      name: `SOD-AY-${stamp}`,
      startsOn: '2026-09-01',
      endsOn: '2027-07-31',
    });
    const term = await createAcademicTerm(client, admin.id, {
      academicYearId: year.id,
      name: 'Term 1',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      sequenceNo: 1,
    });
    const grade = await createGradeLevel(client, admin.id, {
      code: `SOD${String(stamp).slice(-6)}`,
      displayName: 'Grade SOD',
      educationStage: 'PRIMARY',
      sequenceNo: 100 + (stamp % 800),
    });
    const klass = await createClassGroup(client, admin.id, {
      academicYearId: year.id,
      gradeLevelId: grade.id,
      name: 'SOD 1A',
    });
    const { student } = await createStudentDirect(client, admin.id, {
      academicYearId: year.id,
      classGroupId: klass.id,
      givenName: 'SoD',
      familyName: 'Pupil',
      dateOfBirth: '2014-01-01',
      guardian: {
        givenName: 'G',
        familyName: 'Guardian',
        relationship: 'mother',
        email: `g.sod.${stamp}@example.test`,
      },
    });
    return { year, term, klass, student };
  });

  await assert.rejects(
    () =>
      env.connections.withTenantClient(school, (client) =>
        createFeeSchedule(client, admin.id, {
          name: 'Blocked admin schedule',
          academicYearId: ctx.year.id,
          academicTermId: ctx.term.id,
          classGroupId: ctx.klass.id,
          dueOn: '2026-10-31',
          items: [{ code: 'T', description: 'Tuition', quantity: 1, unitPriceKobo: 5_000_00 }],
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'FEE_FINANCE_REQUIRED',
  );

  const accounts = await env.connections.withTenantClient(school, (client) =>
    createSchoolAccount(client, {
      email: `accounts.sod.${stamp}@example.test`,
      password: 'Correct-Horse-Accounts-99!',
      displayName: 'Accounts SoD',
      roleId: 'accounts',
    }),
  );

  await assert.rejects(
    () =>
      env.connections.withTenantClient(school, (client) =>
        createFeeSchedule(client, accounts.id, {
          name: 'Accounts must not create',
          academicYearId: ctx.year.id,
          academicTermId: ctx.term.id,
          classGroupId: ctx.klass.id,
          dueOn: '2026-10-31',
          items: [{ code: 'T', description: 'Tuition', quantity: 1, unitPriceKobo: 1_000_00 }],
        }),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'FEE_FINANCE_REQUIRED',
  );

  const schedule = await env.connections.withTenantClient(school, (client) =>
    createFeeSchedule(client, bursar.id, {
      name: 'Bursar schedule',
      academicYearId: ctx.year.id,
      academicTermId: ctx.term.id,
      classGroupId: ctx.klass.id,
      dueOn: '2026-10-31',
      items: [{ code: 'T', description: 'Tuition', quantity: 1, unitPriceKobo: 5_000_00 }],
    }),
  );
  await env.connections.withTenantClient(school, (client) =>
    setFeeScheduleStatus(client, bursar.id, schedule.id, 'active'),
  );
  const issued = await env.connections.withTenantClient(school, (client) =>
    generateInvoices(client, bursar.id, { feeScheduleId: schedule.id }),
  );
  assert.equal(issued.invoices.length, 1);
  const invoiceId = issued.invoices[0]!.id;

  const rolesDefault = await env.connections.withTenantClient(school, (client) =>
    getFeePaymentRecordRoles(client),
  );
  assert.deepEqual(rolesDefault, ['bursar', 'accounts']);

  await assert.rejects(
    () =>
      env.connections.withTenantClient(school, (client) =>
        recordManualPayment(client, admin.id, {
          studentId: ctx.student.id,
          amountKobo: 5_000_00,
          method: 'cash',
          paidOn: '2026-10-20',
          idempotencyKey: `sod-deny-${stamp}`,
          allocations: [{ invoiceId, amountKobo: 5_000_00 }],
        }),
      ),
    (err: unknown) =>
      err instanceof TenantAccessError && err.code === 'FEE_PAYMENT_RECORD_DENIED',
  );

  await env.connections.withTenantClient(school, (client) =>
    recordManualPayment(client, accounts.id, {
      studentId: ctx.student.id,
      amountKobo: 5_000_00,
      method: 'cash',
      paidOn: '2026-10-20',
      idempotencyKey: `sod-accounts-pay-${stamp}`,
      allocations: [{ invoiceId, amountKobo: 5_000_00 }],
    }),
  );

  await env.connections.withTenantClient(school, (client) =>
    saveFeePaymentRecordRoles(client, admin.id, ['bursar', 'accounts', 'school_admin']),
  );

  const schedule2 = await env.connections.withTenantClient(school, async (client) => {
    const s = await createFeeSchedule(client, bursar.id, {
      name: 'Void target',
      academicYearId: ctx.year.id,
      academicTermId: ctx.term.id,
      classGroupId: ctx.klass.id,
      dueOn: '2026-11-15',
      items: [{ code: 'V', description: 'Void', quantity: 1, unitPriceKobo: 1_000_00 }],
    });
    await setFeeScheduleStatus(client, bursar.id, s.id, 'active');
    await generateInvoices(client, bursar.id, { feeScheduleId: s.id, studentIds: [ctx.student.id] });
    return s;
  });

  const voidTarget = await env.connections.withTenantClient(school, async (client) => {
    const invoices = await client.query(
      `SELECT id FROM student_invoices WHERE fee_schedule_id = $1 AND status = 'issued'`,
      [schedule2.id],
    );
    return String(invoices.rows[0]!.id);
  });

  await assert.rejects(
    () =>
      env.connections.withTenantClient(school, (client) =>
        voidInvoice(client, bursar.id, voidTarget, 'bursar may not void'),
      ),
    (err: unknown) =>
      err instanceof TenantAccessError && err.code === 'FEE_VOID_ADMIN_REQUIRED',
  );

  const voided = await env.connections.withTenantClient(school, (client) =>
    voidInvoice(client, admin.id, voidTarget, 'admin void per policy'),
  );
  assert.equal(voided.status, 'voided');

  const paidInvoice = await env.connections.withTenantClient(school, (client) =>
    getInvoice(client, admin.id, invoiceId),
  );
  assert.equal(paidInvoice.settlement, 'paid');
});