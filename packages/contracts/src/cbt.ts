import { z } from 'zod';

export const CbtExamCreateSchema = z
  .object({
    examPaperId: z.string().uuid(),
    startsAt: z.string().min(10).max(40),
    endsAt: z.string().min(10).max(40),
    durationMinutes: z.number().int().min(5).max(600).optional(),
  })
  .strict();

export const CbtAnswersSaveSchema = z
  .object({
    answers: z
      .array(
        z.object({
          questionId: z.string().uuid(),
          selectedOption: z.enum(['A', 'B', 'C', 'D']),
        }),
      )
      .min(1)
      .max(200),
  })
  .strict();
