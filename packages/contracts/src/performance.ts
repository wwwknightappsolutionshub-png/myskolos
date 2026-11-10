import { z } from 'zod';

export const PerformanceTabSchema = z.enum(['recording', 'academic', 'attendance', 'enrolment']);
export const PerformanceExportFormatSchema = z.enum(['csv', 'excel', 'pdf']);

export const PerformanceRecordingCategorySchema = z.enum([
  'all',
  'registers',
  'scores',
  'report_cards',
]);

export const PerformanceTermQuerySchema = z.object({
  academicTermId: z.string().uuid(),
  view: z.enum(['school', 'teachers']).optional(),
  category: PerformanceRecordingCategorySchema.optional(),
});

export const PerformanceExportQuerySchema = z.object({
  academicTermId: z.string().uuid(),
  tab: PerformanceTabSchema,
  format: PerformanceExportFormatSchema,
});

export const PerformanceSettingsPatchSchema = z
  .object({
    attendanceLinePercent: z.number().int().min(50).max(100).optional(),
    subjectPeriodAttendance: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) => value.attendanceLinePercent !== undefined || value.subjectPeriodAttendance !== undefined,
    { message: 'settings patch is empty' },
  );
