import { z } from 'zod';
import {
  EMAIL_PATTERN,
  PHONE_PATTERN,
  SCHOOL_CODE_PATTERN,
  sanitizeCode,
  sanitizeCountryCode,
  sanitizeEmail,
  sanitizePhone,
  sanitizeText,
} from './sanitize.js';

export const SchoolProfileSchema = z.object({
  displayName: z.string().min(1).max(200),
  legalName: z.string().max(200).nullable(),
  schoolCode: z.string().max(64).nullable(),
  phone: z.string().max(40).nullable(),
  email: z.string().max(254).nullable(),
  addressLine1: z.string().max(200).nullable(),
  city: z.string().max(100).nullable(),
  stateRegion: z.string().max(100).nullable(),
  countryCode: z.string().length(2),
  motto: z.string().max(200).nullable().optional(),
  logoDocumentId: z.string().uuid().nullable().optional(),
  updatedAt: z.string().datetime().optional(),
});

const optionalNullableString = z.union([z.string(), z.null()]).optional();

/** OpenAPI-friendly shape (no transforms). */
export const SchoolProfilePatchObjectSchema = z
  .object({
    displayName: z.string().min(1).max(200),
    legalName: optionalNullableString,
    schoolCode: optionalNullableString,
    phone: optionalNullableString,
    email: optionalNullableString,
    addressLine1: optionalNullableString,
    city: optionalNullableString,
    stateRegion: optionalNullableString,
    countryCode: z
      .string()
      .length(2)
      .regex(/^[A-Z]{2}$/)
      .optional(),
    motto: optionalNullableString,
    logoDocumentId: optionalNullableString,
  })
  .strict();

export const SchoolProfilePatchSchema = SchoolProfilePatchObjectSchema.superRefine(
  (raw, ctx) => {
    const displayName = sanitizeText(raw.displayName, 200);
    if (!displayName) {
      ctx.addIssue({
        code: 'custom',
        path: ['displayName'],
        message: 'Display name is required',
      });
    }

    if (raw.schoolCode != null && String(raw.schoolCode).trim() !== '') {
      const code = sanitizeCode(raw.schoolCode, 32);
      if (!code || !SCHOOL_CODE_PATTERN.test(code)) {
        ctx.addIssue({
          code: 'custom',
          path: ['schoolCode'],
          message: 'Use 1–32 characters: letters, numbers, hyphens (e.g. VSS)',
        });
      }
    }

    if (raw.email != null && String(raw.email).trim() !== '') {
      const email = sanitizeEmail(raw.email);
      if (!email || !EMAIL_PATTERN.test(email)) {
        ctx.addIssue({
          code: 'custom',
          path: ['email'],
          message: 'Enter a valid email address',
        });
      }
    }

    if (raw.phone != null && String(raw.phone).trim() !== '') {
      const phone = sanitizePhone(raw.phone);
      if (!phone || !PHONE_PATTERN.test(phone)) {
        ctx.addIssue({
          code: 'custom',
          path: ['phone'],
          message: 'Enter a valid phone number',
        });
      }
    }
  })
  .transform((raw) => {
    const displayName = sanitizeText(raw.displayName, 200) ?? '';
    const legalName =
      raw.legalName === undefined ? undefined : sanitizeText(raw.legalName, 200);
    const schoolCode =
      raw.schoolCode === undefined
        ? undefined
        : String(raw.schoolCode).trim() === ''
          ? null
          : sanitizeCode(raw.schoolCode, 32);
    const phone =
      raw.phone === undefined
        ? undefined
        : String(raw.phone).trim() === ''
          ? null
          : sanitizePhone(raw.phone);
    const email =
      raw.email === undefined
        ? undefined
        : String(raw.email).trim() === ''
          ? null
          : sanitizeEmail(raw.email);
    const addressLine1 =
      raw.addressLine1 === undefined ? undefined : sanitizeText(raw.addressLine1, 200);
    const city = raw.city === undefined ? undefined : sanitizeText(raw.city, 100);
    const stateRegion =
      raw.stateRegion === undefined ? undefined : sanitizeText(raw.stateRegion, 100);
    const countryCode =
      raw.countryCode === undefined
        ? undefined
        : (sanitizeCountryCode(raw.countryCode) ?? undefined);
    return {
      displayName,
      legalName,
      schoolCode,
      phone,
      email,
      addressLine1,
      city,
      stateRegion,
      countryCode,
    };
  });

export const SetupChecklistItemSchema = z.object({
  code: z.enum(['school_profile', 'academic_year', 'campus', 'staff_directory']),
  title: z.string(),
  status: z.enum(['complete', 'incomplete', 'deferred']),
  requiredForPilot: z.boolean(),
  detail: z.string(),
  /** Time-sensitive reminder: green on track · orange due soon · red overdue. */
  urgency: z.enum(['green', 'orange', 'red']),
  urgencyLabel: z.string(),
  daysOpen: z.number().int().nonnegative(),
});

export const SchoolSetupResponseSchema = z.object({
  tenantId: z.string().uuid(),
  profile: SchoolProfileSchema.nullable(),
  checklist: z.array(SetupChecklistItemSchema),
  /** Derived: all requiredForPilot checklist items are complete. */
  setupComplete: z.boolean(),
});

export type SchoolProfilePatch = z.infer<typeof SchoolProfilePatchSchema>;
