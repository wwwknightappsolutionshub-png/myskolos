import { z } from 'zod';

export const ResultDraftCreateSchema = z
  .object({
    classSubjectOfferingId: z.string().uuid(),
    academicTermId: z.string().uuid(),
  })
  .strict();

export const ResultSupersedeSchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const ResultCommentSchema = z
  .object({
    commentText: z.string().max(2000),
  })
  .strict();

export const TranscriptIssueSchema = z
  .object({
    studentId: z.string().uuid(),
    academicYearId: z.string().uuid(),
    commentText: z.string().max(2000).optional().nullable(),
  })
  .strict();
