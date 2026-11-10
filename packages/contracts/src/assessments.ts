import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const AssessmentTypeSchema = z.enum(['classwork', 'test', 'exam', 'other']);
export const AssessmentStatusSchema = z.enum(['draft', 'open', 'closed']);

export const AssessmentCreateSchema = z.object({
  classSubjectOfferingId: z.string().uuid(),
  academicTermId: z.string().uuid(),
  title: z.string().trim().min(1).max(160),
  assessmentType: AssessmentTypeSchema,
  maxScore: z.number().positive().max(10000),
  weight: z.number().min(0).max(100).optional().nullable(),
  dueOn: isoDate.optional().nullable(),
  status: z.enum(['draft', 'open']).optional(),
});

export const AssessmentPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    maxScore: z.number().positive().max(10000).optional(),
    weight: z.number().min(0).max(100).optional().nullable(),
    dueOn: isoDate.optional().nullable(),
    status: AssessmentStatusSchema.optional(),
  })
  .strict();

export const AssessmentScoresSaveSchema = z.object({
  records: z
    .array(
      z.object({
        studentId: z.string().uuid(),
        score: z.number(),
      }),
    )
    .min(1)
    .max(200),
});
