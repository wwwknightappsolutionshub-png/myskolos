import { z } from 'zod';

export const TeachingRoomCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    code: z.string().trim().min(1).max(32),
    capacity: z.number().int().positive().optional().nullable(),
  })
  .strict();

export const TimesheetSlotUpsertSchema = z
  .object({
    bellPeriodId: z.string().uuid(),
    weekday: z.number().int().min(1).max(7),
    activityLabel: z.string().max(120).optional().nullable(),
    subjectId: z.string().uuid().optional().nullable(),
    staffProfileId: z.string().uuid().optional().nullable(),
    roomId: z.string().uuid().optional().nullable(),
  })
  .strict();

export const TimetableSubstitutionCreateSchema = z
  .object({
    slotId: z.string().uuid(),
    onDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    coverStaffProfileId: z.string().uuid(),
    coverRoomId: z.string().uuid().optional().nullable(),
    reason: z.string().max(500).optional().nullable(),
  })
  .strict();
