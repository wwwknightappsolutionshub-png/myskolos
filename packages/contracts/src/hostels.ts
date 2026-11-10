import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const hhmm = z.string().regex(/^\d{2}:\d{2}$/);
const personName = z
  .string()
  .trim()
  .min(2)
  .max(160)
  .regex(/^[\p{L}][\p{L} .'-]*$/u, 'Use letters, spaces, hyphen or apostrophe only');

export const HostelCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    genderFor: z.enum(['boys', 'girls']),
  })
  .strict();

export const HostelPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    genderFor: z.enum(['boys', 'girls']).optional(),
    amountKobo: z.number().int().min(0).max(100_000_000_000).optional(),
    customFields: z
      .array(
        z
          .object({
            label: z.string().trim().min(1).max(80),
            value: z.string().trim().max(500),
          })
          .strict(),
      )
      .max(40)
      .optional(),
  })
  .strict();

export const HostelRoomCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    beds: z.number().int().min(1).max(40),
  })
  .strict();

export const HostelHouseMasterAssignSchema = z
  .object({
    staffAccountId: z.string().uuid(),
    hostelId: z.string().uuid(),
  })
  .strict();

export const HostelBoarderAssignSchema = z
  .object({
    studentId: z.string().uuid(),
    roomId: z.string().uuid(),
    academicYearId: z.string().uuid(),
    academicTermId: z.string().uuid(),
  })
  .strict();

export const HostelIncidentCreateSchema = z
  .object({
    hostelId: z.string().uuid().nullable().optional(),
    title: z.string().trim().min(1).max(200),
    location: z.string().trim().min(1).max(200),
    incidentDate: isoDate,
    incidentTime: hhmm,
    fatalityCode: z.enum(['none', 'injury', 'fatality']),
    supportNeeds: z.string().trim().max(1000).optional(),
    otherComments: z.string().trim().max(2000).optional(),
  })
  .strict();

export const HostelVisitorCreateSchema = z
  .object({
    hostelId: z.string().uuid(),
    studentId: z.string().uuid().nullable().optional(),
    visitorName: personName,
    purpose: z.string().trim().max(500).optional(),
  })
  .strict();

export const HostelLeaveOutCreateSchema = z
  .object({
    hostelId: z.string().uuid(),
    studentId: z.string().uuid(),
    startsOn: isoDate,
    endsOn: isoDate,
    reason: z.string().trim().min(1).max(500),
  })
  .strict();

export const HostelLeaveOutPatchSchema = z
  .object({
    status: z.enum(['pending', 'approved', 'denied', 'out', 'returned', 'late']),
  })
  .strict();
