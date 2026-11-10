import { z } from 'zod';

export const NotifyAudienceSchema = z.enum([
  'school',
  'staff',
  'students',
  'guardians',
  'class',
]);

export const ChatThreadCreateSchema = z
  .object({
    subject: z.string().trim().min(1).max(160),
    peerAccountId: z.string().uuid().optional(),
    destination: z.enum(['account', 'office']).optional(),
    threadKind: z.enum(['direct', 'support', 'class_notice']).optional(),
  })
  .strict();

export const ChatMessageCreateSchema = z
  .object({
    body: z.string().trim().min(1).max(8000),
  })
  .strict();

export const SchoolBroadcastSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    body: z.string().trim().min(1).max(4000),
    audience: NotifyAudienceSchema,
    classGroupId: z.string().uuid().optional().nullable(),
    urgent: z.boolean().optional(),
  })
  .strict();

export const QuietHoursPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    startsAt: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'startsAt must be HH:MM')
      .optional(),
    endsAt: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'endsAt must be HH:MM')
      .optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.enabled !== undefined || value.startsAt !== undefined || value.endsAt !== undefined,
    { message: 'quiet hours patch is empty' },
  )
  .refine((value) => !value.startsAt || !value.endsAt || value.startsAt !== value.endsAt, {
    message: 'quiet hours must cover a non-zero interval',
  });

export const PlatformBroadcastSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    body: z.string().trim().min(1).max(4000),
    audience: z.enum(['school_admins', 'all_staff', 'all_accounts']).default('school_admins'),
    tenantIds: z.array(z.string().uuid()).max(200).optional(),
  })
  .strict();

export const PlatformChatCreateSchema = z
  .object({
    tenantId: z.string().uuid(),
    subject: z.string().trim().min(1).max(160),
    firstMessage: z.string().trim().min(1).max(8000),
  })
  .strict();
