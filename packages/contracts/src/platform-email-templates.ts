import { z } from 'zod';

export const PlatformEmailSystemKeySchema = z.enum([
  'new_tenant_registration',
  'incomplete_onboarding',
  'trial_period_ending',
  'successful_onboarded',
]);

export const PlatformEmailTemplateSchema = z.object({
  id: z.string().uuid(),
  slug: z.string().min(1).max(80),
  systemKey: PlatformEmailSystemKeySchema.nullable(),
  name: z.string().min(1).max(200),
  description: z.string().max(500),
  subject: z.string().min(1).max(300),
  preheader: z.string().max(300),
  heading: z.string().max(200),
  bodyHtml: z.string().max(50_000),
  ctaLabel: z.string().max(120),
  ctaUrl: z.string().max(2000),
  footerHtml: z.string().max(20_000),
  isSystem: z.boolean(),
  updatedAt: z.string(),
});

export const PlatformEmailTemplateCreateSchema = z
  .object({
    name: z.string().min(1).max(200),
    description: z.string().max(500).optional(),
    subject: z.string().min(1).max(300),
    preheader: z.string().max(300).optional(),
    heading: z.string().max(200).optional(),
    bodyHtml: z.string().max(50_000).optional(),
    ctaLabel: z.string().max(120).optional(),
    ctaUrl: z.string().max(2000).optional(),
    footerHtml: z.string().max(20_000).optional(),
    slug: z.string().min(1).max(80).optional(),
  })
  .strict();

export const PlatformEmailTemplateUpdateSchema = PlatformEmailTemplateCreateSchema;

export const PlatformEmailTemplatePreviewSchema = z
  .object({
    vars: z.record(z.string(), z.string()).optional(),
  })
  .strict();

export type PlatformEmailTemplateCreate = z.infer<typeof PlatformEmailTemplateCreateSchema>;
export type PlatformEmailTemplateUpdate = z.infer<typeof PlatformEmailTemplateUpdateSchema>;
