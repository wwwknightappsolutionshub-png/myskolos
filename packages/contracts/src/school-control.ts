import { z } from 'zod';

const FieldAsk = z.enum(['off', 'optional', 'required']);

export const SchoolControlPatchSchema = z
  .object({
    admissionAuto: z.boolean().optional(),
    admissionMode: z.enum(['school', 'class', 'random']).optional(),
    admissionFormat: z.string().min(1).max(80).optional(),
    notifyEmail: z.boolean().optional(),
    notifySms: z.boolean().optional(),
    notifyPush: z.boolean().optional(),
    whatsappSchoolEnabled: z.boolean().optional(),
    whatsappNumber: z.string().max(20).nullable().optional(),
    smsSenderName: z.string().max(11).nullable().optional(),
    requestSmsSender: z.boolean().optional(),
    admissionsOnline: z.boolean().optional(),
    admissionsIntro: z.string().max(4000).optional(),
    admissionsNotifySms: z.boolean().optional(),
    admissionsCopyEmail: z.string().max(254).nullable().optional(),
    admissionsOfferLetter: z.string().max(8000).optional(),
    admissionsOpenGradeIds: z.array(z.string().uuid()).optional(),
    admissionsFields: z.record(z.string(), FieldAsk).optional(),
    principalAccountIds: z.array(z.string().uuid()).optional(),
    headTeacherAccountIds: z.array(z.string().uuid()).optional(),
    inboxOfficerAccountIds: z.array(z.string().uuid()).optional(),
    admissionsOfficerAccountIds: z.array(z.string().uuid()).optional(),
    extraQuestions: z.array(z.string().min(1).max(120)).max(20).optional(),
    extraDocuments: z.array(z.string().min(1).max(120)).max(20).optional(),
    reportPositionPrint: z.boolean().optional(),
    reportPositionFamilies: z.boolean().optional(),
    behaviourPointsEnabled: z.boolean().optional(),
    weeklyUpdatesEnabled: z.boolean().optional(),
    displayName: z.string().min(1).max(200).optional(),
    motto: z.string().max(200).nullable().optional(),
    addressLine1: z.string().max(200).nullable().optional(),
    phone: z.string().max(40).nullable().optional(),
    email: z.string().max(254).nullable().optional(),
    logoDocumentId: z.string().uuid().nullable().optional(),
    feePaymentRecordRoles: z
      .array(z.enum(['bursar', 'accounts', 'school_admin']))
      .min(1)
      .optional(),
  })
  .strict();

export const SchoolControlBvnSchema = z.object({
  bvn: z.string().min(11).max(20),
});

export const BehaviourPointCategoryCreateSchema = z.object({
  kind: z.enum(['commendation', 'concern']),
  name: z.string().min(1).max(80),
  points: z.number().int().min(1).max(10),
});

export const PaystackConnectionSchema = z.object({
  paystackSubaccountCode: z.string().max(40).nullable().optional(),
  acceptPaystack: z.boolean().optional(),
});
