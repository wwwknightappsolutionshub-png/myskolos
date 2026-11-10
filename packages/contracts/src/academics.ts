import { z } from 'zod';
import { sanitizeCode, sanitizeText } from './sanitize.js';

/** OpenAPI-friendly shape (no transforms). */
export const AcademicYearCreateObjectSchema = z.object({
  name: z.string().min(1).max(100),
  startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(['draft', 'active', 'closed']).optional(),
});

export const AcademicYearCreateSchema = AcademicYearCreateObjectSchema.transform((raw) => ({
  ...raw,
  name: sanitizeText(raw.name, 100) ?? '',
})).superRefine((data, ctx) => {
  if (!data.name) {
    ctx.addIssue({ code: 'custom', path: ['name'], message: 'Year name is required' });
  }
  if (data.startsOn >= data.endsOn) {
    ctx.addIssue({
      code: 'custom',
      path: ['endsOn'],
      message: 'End date must be after start date',
    });
  }
});

export const GradeLevelCreateSchema = z.object({
  code: z.string().min(1).max(32),
  displayName: z.string().min(1).max(100),
  educationStage: z.enum(['KG', 'PRIMARY', 'JSS', 'SSS', 'OTHER']),
  sequenceNo: z.number().int().nonnegative(),
});

export const ClassGroupCreateSchema = z.object({
  academicYearId: z.string().uuid(),
  gradeLevelId: z.string().uuid(),
  campusId: z.string().uuid().nullable().optional(),
  name: z.string().min(1).max(100),
  capacity: z.number().int().positive().nullable().optional(),
});

/** OpenAPI-friendly shape (no transforms). */
export const CampusCreateObjectSchema = z.object({
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(120),
  addressLine1: z.string().max(200).nullable().optional(),
  city: z.string().max(100).nullable().optional(),
  stateRegion: z.string().max(100).nullable().optional(),
  countryCode: z.string().length(2).optional(),
  isDefault: z.boolean().optional(),
});

export const CampusCreateSchema = CampusCreateObjectSchema.transform((raw) => ({
  ...raw,
  code: sanitizeCode(raw.code, 32) ?? '',
  name: sanitizeText(raw.name, 120) ?? '',
  addressLine1:
    raw.addressLine1 === undefined ? undefined : sanitizeText(raw.addressLine1, 200),
  city: raw.city === undefined ? undefined : sanitizeText(raw.city, 100),
  stateRegion:
    raw.stateRegion === undefined ? undefined : sanitizeText(raw.stateRegion, 100),
  countryCode: raw.countryCode?.trim().toUpperCase(),
})).superRefine((data, ctx) => {
  if (!data.code) {
    ctx.addIssue({
      code: 'custom',
      path: ['code'],
      message: 'Campus code is required (e.g. MAIN)',
    });
  }
  if (!data.name) {
    ctx.addIssue({ code: 'custom', path: ['name'], message: 'Campus name is required' });
  }
});

export const CampusPatchSchema = z
  .object({
    code: z.string().min(1).max(32).optional(),
    name: z.string().min(1).max(120).optional(),
    addressLine1: z.string().max(200).nullable().optional(),
    city: z.string().max(100).nullable().optional(),
    stateRegion: z.string().max(100).nullable().optional(),
    countryCode: z.string().length(2).optional(),
    status: z.enum(['active', 'inactive']).optional(),
    isDefault: z.boolean().optional(),
  })
  .strict();

export const ClassArmCreateSchema = z.object({
  classGroupId: z.string().uuid(),
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(100),
  room: z.string().max(80).nullable().optional(),
  capacity: z.number().int().positive().nullable().optional(),
});

export const ClassArmPatchSchema = z
  .object({
    code: z.string().min(1).max(32).optional(),
    name: z.string().min(1).max(100).optional(),
    room: z.string().max(80).nullable().optional(),
    capacity: z.number().int().positive().nullable().optional(),
    status: z.enum(['active', 'inactive']).optional(),
  })
  .strict();

export const AcademicTermCreateSchema = z.object({
  academicYearId: z.string().uuid(),
  name: z.string().min(1).max(100),
  startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sequenceNo: z.number().int().positive(),
  status: z.enum(['draft', 'active', 'closed']).optional(),
});

export const AcademicTermPatchSchema = z
  .object({
    name: z.string().min(1).max(100).optional(),
    startsOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    endsOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    sequenceNo: z.number().int().positive().optional(),
    status: z.enum(['draft', 'active', 'closed']).optional(),
    isCurrent: z.boolean().optional(),
  })
  .strict();

export const SubjectCreateSchema = z.object({
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(120),
  subjectGroup: z.string().max(80).nullable().optional(),
});

export const SubjectPatchSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    subjectGroup: z.string().max(80).nullable().optional(),
    active: z.boolean().optional(),
  })
  .strict();

export const ClassSubjectOfferingCreateSchema = z.object({
  classGroupId: z.string().uuid(),
  subjectId: z.string().uuid(),
});

export const GradingSchemePutSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  components: z
    .array(
      z.object({
        key: z.string().min(1).max(32),
        label: z.string().min(1).max(80),
        weight: z.number().min(0).max(100),
        sequenceNo: z.number().int().positive().optional(),
      }),
    )
    .min(1)
    .max(20),
});

export const GradeBoundariesPutSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  bands: z
    .array(
      z.object({
        gradeLabel: z.string().min(1).max(16),
        minScore: z.number().int().min(0).max(100),
        maxScore: z.number().int().min(0).max(100),
        remark: z.string().max(80).optional(),
        sequenceNo: z.number().int().positive().optional(),
      }),
    )
    .min(1)
    .max(30),
});
