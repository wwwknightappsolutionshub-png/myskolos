import { z } from 'zod';

export const DocumentCategorySchema = z.enum(['general', 'student', 'staff', 'admission']);
export const DocumentOwnerTypeSchema = z.enum([
  'school',
  'student',
  'staff',
  'guardian',
  'application',
]);

export const DocumentUploadMetaSchema = z.object({
  title: z.string().trim().min(1).max(160),
  category: DocumentCategorySchema.default('general'),
  ownerType: DocumentOwnerTypeSchema.default('school'),
  ownerId: z.string().uuid().optional().nullable(),
});

export const DocumentTemplateSaveSchema = z
  .object({
    kind: z.enum(['letterhead', 'report_card', 'transcript']),
    name: z.string().trim().min(1).max(120),
    headerText: z.string().max(2000).optional(),
    bodyText: z.string().max(8000).optional(),
    footerText: z.string().max(2000).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();
