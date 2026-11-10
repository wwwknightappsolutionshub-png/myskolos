import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const hhmm = z.string().regex(/^\d{2}:\d{2}$/);

export const TransportVehicleCreateSchema = z
  .object({
    plateNumber: z.string().trim().min(1).max(32),
    seatCount: z.number().int().min(1).max(200),
    description: z.string().trim().max(500).optional(),
    lastServicedOn: isoDate.nullable().optional(),
    nextServiceOn: isoDate.nullable().optional(),
  })
  .strict();

const personName = z
  .string()
  .trim()
  .min(2)
  .max(160)
  .regex(/^[\p{L}][\p{L} .'-]*$/u, 'Use letters, spaces, hyphen or apostrophe only');
const safeNote = z
  .string()
  .trim()
  .max(500)
  .regex(/^[^<>\u0000-\u0008\u000B\u000C\u000E-\u001F]*$/, 'Remove invalid characters');
const licenseCode = z
  .string()
  .trim()
  .max(80)
  .regex(/^[A-Za-z0-9][A-Za-z0-9 \/-]*$/, 'License number must be letters, numbers, space, / or -');
const whatsappRaw = z
  .string()
  .trim()
  .min(8)
  .max(20)
  .regex(/^\+?[0-9][0-9\s()-]*$/, 'WhatsApp number must be digits, with optional +');

export const TransportDriverCreateSchema = z
  .object({
    staffAccountId: z.string().uuid().optional(),
    email: z.string().trim().email().max(254).optional(),
    fullName: personName,
    whatsappNumber: whatsappRaw.nullable().optional(),
    contactDetails: safeNote.optional(),
    licenseNumber: licenseCode.optional(),
    licenseExpiry: isoDate.nullable().optional(),
    healthConcern: safeNote.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.staffAccountId && !value.email) {
      ctx.addIssue({ code: 'custom', path: ['email'], message: 'Email is required' });
    }
    if (!value.staffAccountId && !value.whatsappNumber) {
      ctx.addIssue({
        code: 'custom',
        path: ['whatsappNumber'],
        message: 'WhatsApp number is required so the password link can be sent',
      });
    }
  });

export const TransportDriverBioPatchSchema = z
  .object({
    fullName: z.string().trim().min(1).max(160).optional(),
    whatsappNumber: z.string().trim().max(20).nullable().optional(),
    contactDetails: z.string().trim().max(500).optional(),
    healthConcern: z.string().trim().max(500).optional(),
  })
  .strict();

export const TransportStopSchema = z.object({
  name: z.string().trim().min(1).max(160),
  pickupTime: hhmm.nullable().optional(),
  dropoffTime: hhmm.nullable().optional(),
});

export const TransportRouteCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    vehicleId: z.string().uuid().nullable().optional(),
    driverId: z.string().uuid().nullable().optional(),
    pickupTime: hhmm.optional(),
    dropoffTime: hhmm.optional(),
    amountKobo: z.number().int().min(0).max(100_000_000_000).optional(),
    stops: z.array(TransportStopSchema).max(200).optional(),
  })
  .strict();

export const TransportRoutePatchSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    vehicleId: z.string().uuid().nullable().optional(),
    driverId: z.string().uuid().nullable().optional(),
    pickupTime: hhmm.optional(),
    dropoffTime: hhmm.optional(),
    amountKobo: z.number().int().min(0).max(100_000_000_000).optional(),
  })
  .strict();

export const TransportClockSchema = z
  .object({
    kind: z.enum(['clock_in', 'clock_out']),
  })
  .strict();

export const TransportStopsReplaceSchema = z
  .object({
    stops: z.array(TransportStopSchema).max(200),
  })
  .strict();

export const TransportStudentAssignSchema = z
  .object({
    studentId: z.string().uuid(),
    academicYearId: z.string().uuid(),
    academicTermId: z.string().uuid(),
    pickupTime: hhmm.nullable().optional(),
    dropoffTime: hhmm.nullable().optional(),
  })
  .strict();

export const TransportFeeSetupSchema = z
  .object({
    amountKobo: z.number().int().min(0).max(100_000_000_000),
  })
  .strict();

export const TransportIncidentCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    location: z.string().trim().min(1).max(200),
    incidentDate: isoDate,
    incidentTime: hhmm,
    fatalityCode: z.string().trim().min(2).max(40),
    supportNeeds: z.string().trim().max(1000).optional(),
    otherComments: z.string().trim().max(2000).optional(),
  })
  .strict();

export const TransportFatalityCreateSchema = z
  .object({
    code: z.string().trim().min(2).max(40),
    label: z.string().trim().min(2).max(80),
  })
  .strict();

export const TransportScanSchema = z
  .object({
    qrToken: z.string().trim().min(16).max(128),
    scanDate: isoDate,
    clientEventId: z.string().trim().min(8).max(80),
    latitude: z.string().trim().max(24).nullable().optional(),
    longitude: z.string().trim().max(24).nullable().optional(),
  })
  .strict();

export const TransportSosSchema = z
  .object({
    latitude: z.string().trim().max(24).nullable().optional(),
    longitude: z.string().trim().max(24).nullable().optional(),
  })
  .strict();

export const SecurityOperativeCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    phoneE164: z.string().trim().min(8).max(20),
  })
  .strict();

const calendarCategory = z.enum(['event', 'exam', 'sports', 'meeting', 'other']);

export const CalendarEventCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    body: z.string().trim().max(2000).optional(),
    eventDate: isoDate,
    endsOn: isoDate.optional(),
    category: calendarCategory.optional(),
    showOnWebsite: z.boolean().optional(),
    askReply: z.boolean().optional(),
  })
  .strict();

export const CalendarEventPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    body: z.string().trim().max(2000).optional(),
    eventDate: isoDate.optional(),
    endsOn: isoDate.optional(),
    category: calendarCategory.optional(),
    showOnWebsite: z.boolean().optional(),
    askReply: z.boolean().optional(),
  })
  .strict();

export const CalendarHolidayHideSchema = z
  .object({
    holidayCode: z.string().trim().min(1).max(80),
  })
  .strict();

export const CalendarHolidayShowSchema = CalendarHolidayHideSchema;

export const ReportCardHideSubjectSchema = z
  .object({
    classGroupId: z.string().uuid(),
    subjectId: z.string().uuid(),
    academicTermId: z.string().uuid(),
    scope: z.enum(['term', 'session', 'until_unhide']),
  })
  .strict();

export const ReportCardUnhideSubjectSchema = z
  .object({
    classGroupId: z.string().uuid(),
    subjectId: z.string().uuid(),
    academicTermId: z.string().uuid(),
  })
  .strict();

export const ReportCardFormCommentSchema = z
  .object({
    academicTermId: z.string().uuid(),
    text: z.string().trim().min(1).max(2000),
  })
  .strict();

export const ReportCardClassTermSchema = z
  .object({
    classGroupId: z.string().uuid(),
    academicTermId: z.string().uuid(),
  })
  .strict();

export const PlatformMessagingUpsertSchema = z
  .object({
    smsAdapter: z.enum(['none', 'outbox', 'twilio', 'custom_http']).optional(),
    smsPlatformEnabled: z.boolean().optional(),
    smsSenderId: z.string().trim().max(40).nullable().optional(),
    smsAccountSidSecretRef: z.string().trim().max(200).nullable().optional(),
    smsAuthSecretRef: z.string().trim().max(200).nullable().optional(),
    smsCustomUrl: z.string().trim().url().max(400).nullable().optional(),
    smsCustomSecretRef: z.string().trim().max(200).nullable().optional(),
    waPlatformEnabled: z.boolean().optional(),
    waCustomUrl: z.string().trim().url().max(400).nullable().optional(),
    waCustomSecretRef: z.string().trim().max(200).nullable().optional(),
    pushAdapter: z.enum(['none', 'outbox', 'web_push']).optional(),
    pushPlatformEnabled: z.boolean().optional(),
    vapidPublicKey: z.string().trim().max(400).nullable().optional(),
    vapidPrivateSecretRef: z.string().trim().max(200).nullable().optional(),
    vapidSubject: z.string().trim().max(200).nullable().optional(),
  })
  .strict();

export const TenantChannelFlagsSchema = z
  .object({
    smsEnabled: z.boolean().optional(),
    whatsappEnabled: z.boolean().optional(),
  })
  .strict();

export const SmsOutboxTestSendSchema = z
  .object({
    tenantId: z.string().uuid(),
    to: z.string().trim().min(8).max(20),
    text: z.string().trim().min(1).max(480),
  })
  .strict();

export const PushDeviceRegisterSchema = z
  .object({
    endpoint: z.string().trim().url().max(2000),
    keys: z
      .object({
        p256dh: z.string().trim().min(16).max(512),
        auth: z.string().trim().min(8).max(512),
      })
      .strict(),
    userAgent: z.string().trim().max(200).optional(),
  })
  .strict();

export const PushOutboxTestSendSchema = z
  .object({
    tenantId: z.string().uuid(),
    accountId: z.string().uuid(),
  })
  .strict();

export const TransportDriverAssignRouteSchema = z
  .object({
    routeId: z.string().uuid(),
  })
  .strict();

export const TransportDriverAssignVehicleSchema = z
  .object({
    vehicleId: z.string().uuid().nullable(),
  })
  .strict();

export const TransportGateIdentifySchema = z
  .object({
    kind: z.enum(['driver', 'bus_coordinator', 'parent']),
    uin: z.string().trim().max(40).optional(),
    phone: z.string().trim().max(20).optional(),
  })
  .strict();

export const TransportGateClockSchema = z
  .object({
    token: z.string().trim().min(16).max(200),
    kind: z.enum(['clock_in', 'clock_out']),
  })
  .strict();

export const TransportGateStudentSchema = z
  .object({
    token: z.string().trim().min(16).max(200),
    studentName: z.string().trim().min(2).max(160),
    action: z.enum(['onboard', 'offboard']),
  })
  .strict();
