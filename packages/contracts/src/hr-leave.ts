import { z } from 'zod';

export const LeaveTypeCreateSchema = z
  .object({
    code: z.string().trim().min(2).max(16),
    name: z.string().trim().min(2).max(80),
    entitlementDaysPerYear: z.number().int().min(0).max(366),
  })
  .strict();

export const LeaveTypePatchSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    entitlementDaysPerYear: z.number().int().min(0).max(366).optional(),
    active: z.boolean().optional(),
  })
  .strict();

export const LeaveRequestCreateSchema = z
  .object({
    leaveTypeId: z.string().uuid(),
    startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reason: z.string().trim().min(2).max(800),
  })
  .strict();

export const LeaveDecideSchema = z
  .object({
    note: z.string().trim().max(800).optional(),
  })
  .strict();
