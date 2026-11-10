import { z } from 'zod';

export const PortalGuardianAccessSchema = z.object({
  guardianId: z.string().uuid(),
  email: z.string().trim().email().max(160),
  password: z.string().min(10).max(200),
  displayName: z.string().trim().min(1).max(80),
});

export const PortalStudentAccessSchema = z.object({
  studentId: z.string().uuid(),
  email: z.string().trim().email().max(160),
  password: z.string().min(10).max(200),
  displayName: z.string().trim().min(1).max(80),
});

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const PortalPickupCreateSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(40).optional(),
    relationship: z.string().trim().min(2).max(40),
  })
  .strict();

export const PortalLeaveCreateSchema = z
  .object({
    startsOn: isoDate,
    endsOn: isoDate,
    reason: z.string().trim().min(2).max(500),
  })
  .strict();

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const PortalExeatCreateSchema = z
  .object({
    leaveOn: isoDate,
    leaveAt: hhmm,
    comments: z.string().trim().max(500).optional(),
  })
  .strict();

export const PortalLibraryRequestCreateSchema = z
  .object({
    titleId: z.string().uuid().optional(),
    title: z.string().trim().min(1).max(200),
    author: z.string().trim().max(160).optional(),
    category: z.string().trim().max(80).optional(),
    subject: z.string().trim().max(80).optional(),
    loanOn: isoDate.optional(),
    returnOn: isoDate.optional(),
    comments: z.string().trim().max(500).optional(),
  })
  .strict();

export const PortalLibraryRequestPatchSchema = z
  .object({
    status: z.enum(['accepted', 'declined', 'closed']),
  })
  .strict();

export const PortalHomeworkCreateSchema = z
  .object({
    classGroupId: z.string().uuid(),
    title: z.string().trim().min(2).max(160),
    body: z.string().trim().max(4000).optional(),
    dueOn: isoDate,
  })
  .strict();

export const HomeworkCreateSchema = z
  .object({
    classGroupId: z.string().uuid(),
    title: z.string().trim().min(2).max(160),
    body: z.string().trim().max(4000).optional(),
    dueOn: isoDate,
    publish: z.boolean().optional(),
  })
  .strict();

export const HomeworkPatchSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    body: z.string().trim().max(4000).optional(),
    dueOn: isoDate.optional(),
  })
  .strict();

export const PortalLibraryIssueSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    author: z.string().trim().max(160).optional(),
    accession: z.string().trim().min(1).max(40),
    studentId: z.string().uuid(),
    dueOn: isoDate,
  })
  .strict();

export const PortalLibraryTitleCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    author: z.string().trim().max(160).optional(),
    category: z.string().trim().max(80).optional(),
    subject: z.string().trim().max(80).optional(),
    copies: z.array(z.string().trim().min(1).max(40)).min(1).max(40),
  })
  .strict();

export const PortalResultCheckSchema = z
  .object({
    pinCode: z.string().trim().min(4).max(32),
  })
  .strict();

export const LibraryHoldCreateSchema = z
  .object({
    titleId: z.string().uuid(),
    studentId: z.string().uuid(),
  })
  .strict();

export const LibraryFineAdjustSchema = z
  .object({
    amountKobo: z.number().int().min(0).max(100_000_000_000),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();

export const LibraryRulesPutSchema = z
  .object({
    dailyFineKobo: z.number().int().min(0).max(100_000_000),
    maxOpenLoans: z.number().int().min(1).max(40),
  })
  .strict();
