import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const AttendanceStatusSchema = z.enum(['present', 'absent', 'late', 'excused']);
export const AbsenceReasonSchema = z.enum([
  'illness',
  'medical_appointment',
  'family_matter',
  'transport',
  'other',
]);

export const AttendanceSaveSchema = z.object({
  classGroupId: z.string().uuid(),
  date: isoDate,
  teacherComment: z.string().max(500).nullable().optional(),
  records: z
    .array(
      z.object({
        studentId: z.string().uuid(),
        status: AttendanceStatusSchema,
        absenceReason: AbsenceReasonSchema.nullable().optional(),
        absenceAuthorised: z.boolean().nullable().optional(),
      }),
    )
    .max(200),
});

export const SubjectAttendanceSaveSchema = z.object({
  offeringId: z.string().uuid(),
  date: isoDate,
  records: z
    .array(
      z.object({
        studentId: z.string().uuid(),
        status: AttendanceStatusSchema,
      }),
    )
    .min(1)
    .max(200),
});
