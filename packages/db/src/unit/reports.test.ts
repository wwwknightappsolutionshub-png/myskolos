import assert from 'node:assert/strict';
import { test } from 'node:test';
import { escapeCsvCell } from '../file-validation.js';
import {
  buildEnrolmentCsv,
  buildFeesCsv,
  reportExportFilename,
  type EnrolmentReportResult,
  type FeesReportResult,
} from '../reports.js';
import { settlementOf } from '../fees.js';

test('CSV formula injection and whitespace variants are neutralized', () => {
  assert.equal(escapeCsvCell('=1+1'), "'=1+1");
  assert.equal(escapeCsvCell('+cmd'), "'+cmd");
  assert.equal(escapeCsvCell('-2+3'), "'-2+3");
  assert.equal(escapeCsvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(escapeCsvCell('\t=cmd'), "'\t=cmd");
  assert.equal(escapeCsvCell(' =HYPERLINK("x")'), `"' =HYPERLINK(""x"")"`);
  assert.equal(escapeCsvCell('|DDE'), "'|DDE");
  assert.equal(escapeCsvCell('Ada'), 'Ada');
  assert.equal(escapeCsvCell("O'Neill"), "O'Neill");
  assert.equal(escapeCsvCell('a,b'), '"a,b"');
});

test('fee settlement matches operational module rules', () => {
  assert.equal(settlementOf(1000, 0), 'unpaid');
  assert.equal(settlementOf(1000, 400), 'partial');
  assert.equal(settlementOf(1000, 1000), 'paid');
});

test('enrolment and fees CSV builders escape cells and omit secrets', () => {
  const enrolment: EnrolmentReportResult = {
    kind: 'enrolment',
    summary: [],
    rows: [
      {
        enrolmentId: 'e1',
        studentId: 's1',
        admissionNumber: 'ADM-1',
        givenName: '=Hack',
        familyName: 'Okoro',
        studentStatus: 'active',
        enrolmentStatus: 'enrolled',
        academicYearId: 'y1',
        academicYearName: '2026/27',
        classGroupId: 'c1',
        className: 'P1A',
        startedOn: '2026-09-01',
        endedOn: null,
      },
    ],
    total: 1,
    limit: 50,
    offset: 0,
    admissionApplications: null,
  };
  const csv = buildEnrolmentCsv(enrolment);
  assert.match(csv, /'=Hack/);
  assert.doesNotMatch(csv, /password|session|salary/i);

  const fees: FeesReportResult = {
    kind: 'fees',
    currency: 'NGN',
    totals: {
      issuedInvoiceCount: 1,
      totalGrossInvoicedKobo: 5000,
      totalDiscountKobo: 0,
      totalInvoicedKobo: 5000,
      totalGrossAllocatedKobo: 2000,
      totalRefundedKobo: 0,
      totalAllocatedKobo: 2000,
      totalOutstandingKobo: 3000,
      unpaidCount: 0,
      partialCount: 1,
      paidCount: 0,
    },
    rows: [
      {
        invoiceId: 'i1',
        invoiceNumber: 'INV-1',
        studentId: 's1',
        admissionNumber: 'ADM-1',
        givenName: 'Ada',
        familyName: 'Lovelace',
        academicYearId: 'y1',
        academicTermId: 't1',
        currency: 'NGN',
        status: 'issued',
        grossKobo: 5000,
        discountKobo: 0,
        totalKobo: 5000,
        allocatedKobo: 2000,
        refundedKobo: 0,
        outstandingKobo: 3000,
        settlement: 'partial',
        dueOn: '2026-10-01',
        issuedAt: '2026-09-15T00:00:00.000Z',
      },
    ],
    total: 1,
    limit: 50,
    offset: 0,
    disclaimer: 'test',
  };
  const feeCsv = buildFeesCsv(fees);
  assert.match(feeCsv, /INV-1/);
  assert.match(feeCsv, /partial/);
  assert.equal(feeCsv.includes('risk'), false);
  assert.match(reportExportFilename('fees'), /^myskolos-fees-report-\d{4}-\d{2}-\d{2}\.csv$/);
});
