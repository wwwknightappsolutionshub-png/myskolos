import { z } from 'zod';

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const BehaviourAssignSchema = z
  .object({
    assigneeAccountId: uuid,
  })
  .strict();

export const BehaviourDecideSchema = z
  .object({
    outcome: z.string().trim().min(2).max(400),
    confidentialNotes: z.string().trim().max(4000).optional(),
  })
  .strict();

export const BehaviourFollowupCreateSchema = z
  .object({
    body: z.string().trim().min(2).max(800),
    dueOn: isoDate.optional(),
  })
  .strict();
