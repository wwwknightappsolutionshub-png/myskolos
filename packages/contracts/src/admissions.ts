import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const relationship = z.enum(['parent', 'mother', 'father', 'guardian', 'other']);

export const GuardianInputSchema = z.object({
  givenName: z.string().min(1).max(80),
  familyName: z.string().min(1).max(80),
  relationship,
  email: z.string().email().max(120).nullable().optional(),
  phone: z.string().max(40).nullable().optional(),
});

export const ApplicationCreateSchema = z.object({
  academicYearId: z.string().uuid(),
  intendedGradeLevelId: z.string().uuid().nullable().optional(),
  givenName: z.string().min(1).max(80),
  familyName: z.string().min(1).max(80),
  preferredName: z.string().max(80).nullable().optional(),
  dateOfBirth: isoDate,
  guardian: GuardianInputSchema,
});

export const ApplicationPatchSchema = z
  .object({
    givenName: z.string().min(1).max(80).optional(),
    familyName: z.string().min(1).max(80).optional(),
    preferredName: z.string().max(80).nullable().optional(),
    dateOfBirth: isoDate.optional(),
    intendedGradeLevelId: z.string().uuid().nullable().optional(),
  })
  .strict();

export const ApplicationDecisionSchema = z.object({
  decision: z.enum(['review', 'offer', 'accept', 'reject', 'withdraw', 'waitlist']),
  reason: z.string().max(500).optional(),
});

export const EnrolApplicationSchema = z.object({
  classGroupId: z.string().uuid(),
  classArmId: z.string().uuid().nullable().optional(),
});

export const StudentCreateSchema = z.object({
  academicYearId: z.string().uuid(),
  classGroupId: z.string().uuid(),
  classArmId: z.string().uuid().nullable().optional(),
  givenName: z.string().min(1).max(80),
  familyName: z.string().min(1).max(80),
  preferredName: z.string().max(80).nullable().optional(),
  dateOfBirth: isoDate,
  gender: z.enum(['female', 'male', 'other', 'unspecified']).nullable().optional(),
  contactEmail: z.string().email().max(120).nullable().optional(),
  addressLine: z.string().max(240).nullable().optional(),
  customFields: z.record(z.string().max(40), z.string().max(200)).optional(),
  photoDocumentId: z.string().uuid().nullable().optional(),
  admissionNumber: z.string().min(1).max(40).nullable().optional(),
  guardian: GuardianInputSchema,
});

export const StudentPatchSchema = z
  .object({
    givenName: z.string().min(1).max(80).optional(),
    familyName: z.string().min(1).max(80).optional(),
    preferredName: z.string().max(80).nullable().optional(),
    dateOfBirth: isoDate.optional(),
    status: z.enum(['active', 'withdrawn', 'inactive']).optional(),
    gender: z.enum(['female', 'male', 'other', 'unspecified']).nullable().optional(),
    contactEmail: z.string().email().max(120).nullable().optional(),
    addressLine: z.string().max(240).nullable().optional(),
    customFields: z.record(z.string().max(40), z.string().max(200)).optional(),
    photoDocumentId: z.string().uuid().nullable().optional(),
  })
  .strict();
