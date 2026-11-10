import { z } from 'zod';

export const AnnouncementAudienceSchema = z.enum([
  'school',
  'staff',
  'students',
  'guardians',
  'class',
]);

export const AnnouncementCreateSchema = z.object({
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(8000),
  audienceType: AnnouncementAudienceSchema,
  classGroupId: z.string().uuid().optional().nullable(),
  expiresAt: z.string().min(10).optional().nullable(),
  urgent: z.boolean().optional(),
  emailFamilies: z.boolean().optional(),
  showOnWebsite: z.boolean().optional(),
});

export const AnnouncementPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    body: z.string().trim().min(1).max(8000).optional(),
    audienceType: AnnouncementAudienceSchema.optional(),
    classGroupId: z.string().uuid().optional().nullable(),
    expiresAt: z.string().min(10).optional().nullable(),
    urgent: z.boolean().optional(),
    emailFamilies: z.boolean().optional(),
    showOnWebsite: z.boolean().optional(),
  })
  .strict();
