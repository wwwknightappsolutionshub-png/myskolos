import { z } from 'zod';

export const ReportKindSchema = z.enum(['enrolment', 'attendance', 'results', 'fees', 'staff']);
export type ReportKind = z.infer<typeof ReportKindSchema>;

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD');

const Uuid = z.string().uuid();

const Paging = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).optional(),
});

export const EnrolmentReportQuerySchema = Paging.extend({
  academicYearId: Uuid.optional(),
  classGroupId: Uuid.optional(),
  status: z.enum(['enrolled', 'withdrawn', 'transferred']).optional(),
});
export type EnrolmentReportQuery = z.infer<typeof EnrolmentReportQuerySchema>;

export const AttendanceReportQuerySchema = Paging.extend({
  classGroupId: Uuid.optional(),
  from: IsoDate,
  to: IsoDate,
});
export type AttendanceReportQuery = z.infer<typeof AttendanceReportQuerySchema>;

export const ResultsReportQuerySchema = Paging.extend({
  academicTermId: Uuid.optional(),
  classSubjectOfferingId: Uuid.optional(),
});
export type ResultsReportQuery = z.infer<typeof ResultsReportQuerySchema>;

export const FeesReportQuerySchema = Paging.extend({
  academicYearId: Uuid.optional(),
  academicTermId: Uuid.optional(),
  settlement: z.enum(['unpaid', 'partial', 'paid']).optional(),
  /** Issued invoices only by default; voided excluded unless explicitly requested. */
  includeVoided: z
    .enum(['0', '1'])
    .optional()
    .transform((v) => v === '1'),
});
export type FeesReportQuery = z.infer<typeof FeesReportQuerySchema>;

export const StaffReportQuerySchema = Paging.extend({
  status: z.enum(['active', 'inactive', 'suspended']).optional(),
  q: z.string().max(80).optional(),
});
export type StaffReportQuery = z.infer<typeof StaffReportQuerySchema>;
