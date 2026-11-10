import { z } from 'zod';

export const ImportCommitSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(120),
});

export const ImportEntityTypeSchema = z.enum(['students', 'guardians', 'teachers']);

export const ImportMappingSchema = z.object({
  mapping: z.record(z.string().min(1).max(80), z.string().min(1).max(120)),
});
