import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const StaffCreateSchema = z.object({
  givenName: z.string().trim().min(1).max(80),
  familyName: z.string().trim().min(1).max(80),
  accountId: z.string().uuid().optional().nullable(),
  jobTitle: z.string().trim().max(80).optional().nullable(),
  department: z.string().trim().max(80).optional().nullable(),
  startedOn: isoDate.optional().nullable(),
  endedOn: isoDate.optional().nullable(),
});

export const StaffPatchSchema = z
  .object({
    givenName: z.string().trim().min(1).max(80).optional(),
    familyName: z.string().trim().min(1).max(80).optional(),
    employmentStatus: z.enum(['active', 'inactive', 'suspended']).optional(),
    jobTitle: z.string().trim().max(80).optional().nullable(),
    department: z.string().trim().max(80).optional().nullable(),
    startedOn: isoDate.optional().nullable(),
    endedOn: isoDate.optional().nullable(),
    phoneWhatsapp: z.string().trim().max(40).optional().nullable(),
    addressLine: z.string().trim().max(240).optional().nullable(),
    bankName: z.string().trim().max(80).optional().nullable(),
    accountName: z.string().trim().max(120).optional().nullable(),
    accountNumber: z.string().trim().max(20).optional().nullable(),
  })
  .strict();

export const StaffSelfPatchSchema = z
  .object({
    givenName: z.string().trim().min(1).max(80).optional(),
    familyName: z.string().trim().min(1).max(80).optional(),
    jobTitle: z.string().trim().max(80).optional().nullable(),
    department: z.string().trim().max(80).optional().nullable(),
    startedOn: isoDate.optional().nullable(),
    phoneWhatsapp: z.string().trim().max(40).optional().nullable(),
    addressLine: z.string().trim().max(240).optional().nullable(),
  })
  .strict();

export const FormTeacherCreateSchema = z.object({
  staffProfileId: z.string().uuid(),
  classGroupId: z.string().uuid(),
  startsOn: isoDate,
  endsOn: isoDate.optional().nullable(),
});

export const TeachingCreateSchema = z.object({
  staffProfileId: z.string().uuid(),
  classSubjectOfferingId: z.string().uuid(),
  startsOn: isoDate,
  endsOn: isoDate.optional().nullable(),
});

export const AssignmentPatchSchema = z
  .object({
    endsOn: isoDate.optional().nullable(),
    status: z.enum(['active', 'ended']).optional(),
  })
  .strict();

export const STAFF_INVITE_ROLES = [
  'teacher',
  'school_admin',
  'bursar',
  'health_officer',
  'librarian',
  'house_master',
  'storekeeper',
  'driver',
  'bus_coordinator',
] as const;

export type StaffInviteRole = (typeof STAFF_INVITE_ROLES)[number];

export function splitStaffFullName(fullName: string): { givenName: string; familyName: string } {
  const trimmed = fullName.trim().replace(/\s+/g, ' ');
  const space = trimmed.indexOf(' ');
  if (space < 1) {
    return { givenName: trimmed.slice(0, 80), familyName: trimmed.slice(0, 80) };
  }
  return {
    givenName: trimmed.slice(0, space).slice(0, 80),
    familyName: trimmed.slice(space + 1).slice(0, 80),
  };
}

export const StaffInviteCreateSchema = z.object({
  email: z.string().trim().email().max(254),
  role: z.enum(STAFF_INVITE_ROLES),
  givenName: z.string().trim().max(80).optional(),
  familyName: z.string().trim().max(80).optional(),
  fullName: z.string().trim().min(1).max(160).optional(),
  phoneWhatsapp: z
    .string()
    .trim()
    .max(40)
    .regex(/^[+()\d][\d+()\-\s]{5,38}$/, 'Enter a valid WhatsApp number')
    .optional(),
  addressLine: z.string().trim().min(1).max(200).optional(),
  monthlySalaryNaira: z.number().int().min(1).max(100_000_000).optional(),
});

export const StaffInviteConsumeSchema = z.object({
  token: z.string().trim().min(16).max(128),
  newPassword: z.string().min(10).max(200),
});
