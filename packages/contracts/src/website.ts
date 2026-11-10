import { z } from 'zod';

export const WebsitePageSlugSchema = z.enum(['home', 'about', 'leadership', 'admissions']);

export const WebsitePagePatchSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    body: z.string().max(20000),
  })
  .strict();

export const WebsiteSeoPatchSchema = z
  .object({
    siteTitle: z.string().trim().max(80),
    siteDescription: z.string().trim().max(200),
    robotsIndex: z.boolean(),
  })
  .strict();
