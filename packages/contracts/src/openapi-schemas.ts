import { z } from 'zod';
import {
  AcademicTermCreateSchema,
  AcademicTermPatchSchema,
  AcademicYearCreateObjectSchema,
  CampusCreateObjectSchema,
  CampusPatchSchema,
  ClassArmCreateSchema,
  ClassArmPatchSchema,
  ClassGroupCreateSchema,
  ClassSubjectOfferingCreateSchema,
  GradeLevelCreateSchema,
  SubjectCreateSchema,
  SubjectPatchSchema,
} from './academics.js';
import {
  ApplicationCreateSchema,
  ApplicationDecisionSchema,
  ApplicationPatchSchema,
  EnrolApplicationSchema,
  StudentCreateSchema,
  StudentPatchSchema,
  GuardianInputSchema,
} from './admissions.js';
import { AnnouncementCreateSchema, AnnouncementPatchSchema } from './announcements.js';
import {
  AssessmentCreateSchema,
  AssessmentPatchSchema,
  AssessmentScoresSaveSchema,
} from './assessments.js';
import {
  FormTeacherCreateSchema,
  TeachingCreateSchema,
  AssignmentPatchSchema,
  StaffCreateSchema,
  StaffPatchSchema,
  StaffSelfPatchSchema,
  StaffInviteCreateSchema,
  StaffInviteConsumeSchema,
} from './assignments.js';
import { AttendanceSaveSchema, SubjectAttendanceSaveSchema } from './attendance.js';
import { DocumentTemplateSaveSchema, DocumentUploadMetaSchema } from './documents.js';
import {
  FeeScheduleCreateSchema,
  FeeSchedulePatchSchema,
  InvoiceGenerateSchema,
  InvoiceVoidSchema,
  PaymentCreateSchema,
  PaymentRefundSchema,
  PaymentReverseSchema,
  ResultPinSaleCreateSchema,
} from './fees.js';
import { ImportCommitSchema, ImportMappingSchema } from './imports.js';
import {
  MedicsExcuseCreateSchema,
  MedicsIncidentCreateSchema,
  MedicsStockCreateSchema,
  MedicsStockMoveSchema,
} from './medics.js';
import {
  mfaAdminResetSchema,
  mfaChallengeRecoverySchema,
  mfaChallengeTotpSchema,
  mfaEnrollConfirmSchema,
} from './mfa.js';
import { ProvisionSchoolRequestSchema, ProvisionSchoolResponseSchema } from './onboarding.js';
import {
  PayPeriodCreateSchema,
  PayrollEntryCreateSchema,
  PayrollLinePatchSchema,
  PayrollAdvanceCreateSchema,
  PayrollAdvancePatchSchema,
  PayrollRunCreateSchema,
  StaffPayItemsReplaceSchema,
} from './payroll.js';
import {
  PortalGuardianAccessSchema,
  PortalLibraryRequestCreateSchema,
  PortalLibraryTitleCreateSchema,
  PortalStudentAccessSchema,
  HomeworkCreateSchema,
  HomeworkPatchSchema,
} from './portals.js';
import { CbtAnswersSaveSchema, CbtExamCreateSchema } from './cbt.js';
import {
  LeaveDecideSchema,
  LeaveRequestCreateSchema,
  LeaveTypeCreateSchema,
  LeaveTypePatchSchema,
} from './hr-leave.js';
import {
  BehaviourAssignSchema,
  BehaviourDecideSchema,
  BehaviourFollowupCreateSchema,
} from './behaviour.js';
import { WebsitePagePatchSchema, WebsiteSeoPatchSchema } from './website.js';
import {
  StoreAssetAllocateSchema,
  StoreAssetCreateSchema,
  StoreAssetDisposeSchema,
  StoreAssetPatchSchema,
} from './store.js';
import { PerformanceExportQuerySchema, PerformanceSettingsPatchSchema } from './performance.js';
import {
  ResultCommentSchema,
  ResultDraftCreateSchema,
  ResultSupersedeSchema,
  TranscriptIssueSchema,
} from './results.js';
import {
  TeachingRoomCreateSchema,
  TimesheetSlotUpsertSchema,
  TimetableSubstitutionCreateSchema,
} from './timesheet.js';
import { SchoolProfilePatchObjectSchema } from './school-setup.js';
import {
  PaymentSetupActObjectSchema,
  PaymentSetupBankObjectSchema,
  PaymentSetupRequestObjectSchema,
} from './payment-setup.js';
import {
  PlatformEmailTemplateCreateSchema,
  PlatformEmailTemplatePreviewSchema,
  PlatformEmailTemplateUpdateSchema,
} from './platform-email-templates.js';
import {
  AccountingPeriodReopenSchema,
  CashbookCreateSchema,
  CashbookReviewSchema,
  ChartAccountCreateSchema,
  ChartAccountPatchSchema,
  DeletionRequestCreateSchema,
  DeletionRequestReviewSchema,
} from './ledger.js';
import { ChatThreadCreateSchema, QuietHoursPatchSchema } from './messaging.js';
import {
  PlatformMessagingUpsertSchema,
  SmsOutboxTestSendSchema,
  PushDeviceRegisterSchema,
  PushOutboxTestSendSchema,
} from './transport.js';
import {
  FamilyFeeCheckoutSchema,
  FamilyPinCheckoutSchema,
  PaystackSettingsUpsertSchema,
} from './paystack.js';

/** Strip draft meta keys that OpenAPI components should not carry. */
function cleanJsonSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const { $schema, ...rest } = schema;
  void $schema;
  return rest;
}

function fromZod(schema: z.ZodType, name: string): Record<string, unknown> {
  try {
    return cleanJsonSchema(z.toJSONSchema(schema) as Record<string, unknown>);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`OpenAPI schema ${name} failed: ${message}`, { cause: err });
  }
}

const SchoolLoginRequestSchema = z
  .object({
    email: z.string().email().max(254),
    password: z.string().min(1).max(1024),
  })
  .strict();

const PasswordResetRequestSchema = z
  .object({
    email: z.string().email().max(254),
  })
  .strict();

const PasswordResetConfirmSchema = z
  .object({
    token: z.string().min(1).max(2048),
    newPassword: z.string().min(8).max(1024),
  })
  .strict();

export const schoolPasswordChangeSchema = z
  .object({
    currentPassword: z.string().min(1).max(1024),
    newPassword: z.string().min(8).max(1024),
  })
  .strict();

const PlatformLoginRequestSchema = z
  .object({
    email: z.string().email().max(254),
    password: z.string().min(1).max(1024),
  })
  .strict();

const PlatformBootstrapSchema = z
  .object({
    email: z.string().email().max(254),
    password: z.string().min(8).max(1024),
    displayName: z.string().min(1).max(200).optional(),
    bootstrapSecret: z.string().min(1).max(512),
  })
  .strict();

const SupportGrantCreateSchema = z
  .object({
    tenantId: z.string().uuid(),
    purpose: z.string().min(3).max(500),
    ticketRef: z.string().min(1).max(200),
    durationMinutes: z.number().int().min(1).max(60),
    dataDomains: z
      .array(
        z.enum([
          'tenant_operations',
          'students',
          'finance',
          'attendance',
          'results',
          'staff',
          'documents',
        ]),
      )
      .min(1)
      .max(7),
    breakGlass: z.boolean().optional(),
  })
  .strict();

const SupportGrantRevokeSchema = z
  .object({
    reason: z.string().min(3).max(500),
  })
  .strict();

const SupportGrantRetrospectiveReviewSchema = z
  .object({
    notes: z.string().min(3).max(2000),
  })
  .strict();

const SupportGrantAssertSchema = z
  .object({
    tenantId: z.string().uuid(),
    requiredDomain: z
      .enum([
        'tenant_operations',
        'students',
        'finance',
        'attendance',
        'results',
        'staff',
        'documents',
      ])
      .optional(),
  })
  .strict();

/** Named OpenAPI component schemas derived from existing Zod contracts. */
export const openApiComponentSchemas: Record<string, Record<string, unknown>> = {
  Problem: {
    type: 'object',
    required: ['title', 'status', 'code', 'correlationId'],
    additionalProperties: true,
    properties: {
      type: { type: 'string' },
      title: { type: 'string' },
      status: { type: 'integer' },
      detail: { type: 'string' },
      code: { type: 'string' },
      correlationId: { type: 'string' },
      errors: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            field: { type: 'string' },
            code: { type: 'string' },
          },
        },
      },
    },
  },
  ProvisionSchoolRequest: fromZod(ProvisionSchoolRequestSchema, 'ProvisionSchoolRequest'),
  ProvisionSchoolResponse: fromZod(ProvisionSchoolResponseSchema, 'ProvisionSchoolResponse'),
  SchoolLoginRequest: fromZod(SchoolLoginRequestSchema, 'SchoolLoginRequest'),
  PasswordResetRequest: fromZod(PasswordResetRequestSchema, 'PasswordResetRequest'),
  PasswordResetConfirm: fromZod(PasswordResetConfirmSchema, 'PasswordResetConfirm'),
  SchoolPasswordChange: fromZod(schoolPasswordChangeSchema, 'SchoolPasswordChange'),
  MfaEnrollConfirm: fromZod(mfaEnrollConfirmSchema, 'MfaEnrollConfirm'),
  MfaChallengeTotp: fromZod(mfaChallengeTotpSchema, 'MfaChallengeTotp'),
  MfaChallengeRecovery: fromZod(mfaChallengeRecoverySchema, 'MfaChallengeRecovery'),
  MfaAdminReset: fromZod(mfaAdminResetSchema, 'MfaAdminReset'),
  PlatformLoginRequest: fromZod(PlatformLoginRequestSchema, 'PlatformLoginRequest'),
  PlatformBootstrapRequest: fromZod(PlatformBootstrapSchema, 'PlatformBootstrapRequest'),
  SupportGrantCreate: fromZod(SupportGrantCreateSchema, 'SupportGrantCreate'),
  SupportGrantRevoke: fromZod(SupportGrantRevokeSchema, 'SupportGrantRevoke'),
  SupportGrantRetrospectiveReview: fromZod(
    SupportGrantRetrospectiveReviewSchema,
    'SupportGrantRetrospectiveReview',
  ),
  SupportGrantAssert: fromZod(SupportGrantAssertSchema, 'SupportGrantAssert'),
  SchoolProfilePatch: fromZod(SchoolProfilePatchObjectSchema, 'SchoolProfilePatch'),
  CampusCreate: fromZod(CampusCreateObjectSchema, 'CampusCreate'),
  CampusPatch: fromZod(CampusPatchSchema, 'CampusPatch'),
  ClassArmCreate: fromZod(ClassArmCreateSchema, 'ClassArmCreate'),
  ClassArmPatch: fromZod(ClassArmPatchSchema, 'ClassArmPatch'),
  AcademicYearCreate: fromZod(AcademicYearCreateObjectSchema, 'AcademicYearCreate'),
  GradeLevelCreate: fromZod(GradeLevelCreateSchema, 'GradeLevelCreate'),
  ClassGroupCreate: fromZod(ClassGroupCreateSchema, 'ClassGroupCreate'),
  AcademicTermCreate: fromZod(AcademicTermCreateSchema, 'AcademicTermCreate'),
  AcademicTermPatch: fromZod(AcademicTermPatchSchema, 'AcademicTermPatch'),
  SubjectCreate: fromZod(SubjectCreateSchema, 'SubjectCreate'),
  SubjectPatch: fromZod(SubjectPatchSchema, 'SubjectPatch'),
  ClassSubjectOfferingCreate: fromZod(
    ClassSubjectOfferingCreateSchema,
    'ClassSubjectOfferingCreate',
  ),
  ApplicationCreate: fromZod(ApplicationCreateSchema, 'ApplicationCreate'),
  ApplicationPatch: fromZod(ApplicationPatchSchema, 'ApplicationPatch'),
  ApplicationDecision: fromZod(ApplicationDecisionSchema, 'ApplicationDecision'),
  EnrolApplication: fromZod(EnrolApplicationSchema, 'EnrolApplication'),
  StudentCreate: fromZod(StudentCreateSchema, 'StudentCreate'),
  StudentPatch: fromZod(StudentPatchSchema, 'StudentPatch'),
  GuardianInput: fromZod(GuardianInputSchema, 'GuardianInput'),
  AttendanceSave: fromZod(AttendanceSaveSchema, 'AttendanceSave'),
  SubjectAttendanceSave: fromZod(SubjectAttendanceSaveSchema, 'SubjectAttendanceSave'),
  StaffCreate: fromZod(StaffCreateSchema, 'StaffCreate'),
  StaffPatch: fromZod(StaffPatchSchema, 'StaffPatch'),
  StaffSelfPatch: fromZod(StaffSelfPatchSchema, 'StaffSelfPatch'),
  StaffInviteCreate: fromZod(StaffInviteCreateSchema, 'StaffInviteCreate'),
  StaffInviteConsume: fromZod(StaffInviteConsumeSchema, 'StaffInviteConsume'),
  ChatThreadCreate: fromZod(ChatThreadCreateSchema, 'ChatThreadCreate'),
  QuietHoursPatch: fromZod(QuietHoursPatchSchema, 'QuietHoursPatch'),
  FormTeacherCreate: fromZod(FormTeacherCreateSchema, 'FormTeacherCreate'),
  TeachingCreate: fromZod(TeachingCreateSchema, 'TeachingCreate'),
  AssignmentPatch: fromZod(AssignmentPatchSchema, 'AssignmentPatch'),
  AssessmentCreate: fromZod(AssessmentCreateSchema, 'AssessmentCreate'),
  AssessmentPatch: fromZod(AssessmentPatchSchema, 'AssessmentPatch'),
  AssessmentScoresSave: fromZod(AssessmentScoresSaveSchema, 'AssessmentScoresSave'),
  ResultDraftCreate: fromZod(ResultDraftCreateSchema, 'ResultDraftCreate'),
  ResultSupersede: fromZod(ResultSupersedeSchema, 'ResultSupersede'),
  ResultComment: fromZod(ResultCommentSchema, 'ResultComment'),
  TranscriptIssue: fromZod(TranscriptIssueSchema, 'TranscriptIssue'),
  DocumentTemplateSave: fromZod(DocumentTemplateSaveSchema, 'DocumentTemplateSave'),
  TeachingRoomCreate: fromZod(TeachingRoomCreateSchema, 'TeachingRoomCreate'),
  TimesheetSlotUpsert: fromZod(TimesheetSlotUpsertSchema, 'TimesheetSlotUpsert'),
  TimetableSubstitutionCreate: fromZod(
    TimetableSubstitutionCreateSchema,
    'TimetableSubstitutionCreate',
  ),
  ChartAccountCreate: fromZod(ChartAccountCreateSchema, 'ChartAccountCreate'),
  ChartAccountPatch: fromZod(ChartAccountPatchSchema, 'ChartAccountPatch'),
  AccountingPeriodReopen: fromZod(AccountingPeriodReopenSchema, 'AccountingPeriodReopen'),
  CashbookCreate: fromZod(CashbookCreateSchema, 'CashbookCreate'),
  CashbookReview: fromZod(CashbookReviewSchema, 'CashbookReview'),
  DeletionRequestCreate: fromZod(DeletionRequestCreateSchema, 'DeletionRequestCreate'),
  DeletionRequestReview: fromZod(DeletionRequestReviewSchema, 'DeletionRequestReview'),
  HomeworkCreate: fromZod(HomeworkCreateSchema, 'HomeworkCreate'),
  CbtExamCreate: fromZod(CbtExamCreateSchema, 'CbtExamCreate'),
  CbtAnswersSave: fromZod(CbtAnswersSaveSchema, 'CbtAnswersSave'),
  LeaveTypeCreate: fromZod(LeaveTypeCreateSchema, 'LeaveTypeCreate'),
  LeaveTypePatch: fromZod(LeaveTypePatchSchema, 'LeaveTypePatch'),
  LeaveRequestCreate: fromZod(LeaveRequestCreateSchema, 'LeaveRequestCreate'),
  LeaveDecide: fromZod(LeaveDecideSchema, 'LeaveDecide'),
  StoreAssetCreate: fromZod(StoreAssetCreateSchema, 'StoreAssetCreate'),
  StoreAssetPatch: fromZod(StoreAssetPatchSchema, 'StoreAssetPatch'),
  StoreAssetAllocate: fromZod(StoreAssetAllocateSchema, 'StoreAssetAllocate'),
  StoreAssetDispose: fromZod(StoreAssetDisposeSchema, 'StoreAssetDispose'),
  BehaviourIncidentCreate: fromZod(MedicsIncidentCreateSchema, 'BehaviourIncidentCreate'),
  BehaviourAssign: fromZod(BehaviourAssignSchema, 'BehaviourAssign'),
  BehaviourDecide: fromZod(BehaviourDecideSchema, 'BehaviourDecide'),
  BehaviourFollowupCreate: fromZod(BehaviourFollowupCreateSchema, 'BehaviourFollowupCreate'),
  WebsitePagePatch: fromZod(WebsitePagePatchSchema, 'WebsitePagePatch'),
  WebsiteSeoPatch: fromZod(WebsiteSeoPatchSchema, 'WebsiteSeoPatch'),
  HomeworkPatch: fromZod(HomeworkPatchSchema, 'HomeworkPatch'),
  FeeScheduleCreate: fromZod(FeeScheduleCreateSchema, 'FeeScheduleCreate'),
  FeeSchedulePatch: fromZod(FeeSchedulePatchSchema, 'FeeSchedulePatch'),
  InvoiceGenerate: fromZod(InvoiceGenerateSchema, 'InvoiceGenerate'),
  InvoiceVoid: fromZod(InvoiceVoidSchema, 'InvoiceVoid'),
  PaymentCreate: fromZod(PaymentCreateSchema, 'PaymentCreate'),
  PaymentReverse: fromZod(PaymentReverseSchema, 'PaymentReverse'),
  PaymentRefund: fromZod(PaymentRefundSchema, 'PaymentRefund'),
  ResultPinSaleCreate: fromZod(ResultPinSaleCreateSchema, 'ResultPinSaleCreate'),
  PayPeriodCreate: fromZod(PayPeriodCreateSchema, 'PayPeriodCreate'),
  PayrollRunCreate: fromZod(PayrollRunCreateSchema, 'PayrollRunCreate'),
  PayrollEntryCreate: fromZod(PayrollEntryCreateSchema, 'PayrollEntryCreate'),
  PayrollLinePatch: fromZod(PayrollLinePatchSchema, 'PayrollLinePatch'),
  PayrollAdvanceCreate: fromZod(PayrollAdvanceCreateSchema, 'PayrollAdvanceCreate'),
  MedicsStockCreate: fromZod(MedicsStockCreateSchema, 'MedicsStockCreate'),
  MedicsStockMove: fromZod(MedicsStockMoveSchema, 'MedicsStockMove'),
  MedicsExcuseCreate: fromZod(MedicsExcuseCreateSchema, 'MedicsExcuseCreate'),
  PayrollAdvancePatch: fromZod(PayrollAdvancePatchSchema, 'PayrollAdvancePatch'),
  StaffPayItemsReplace: fromZod(StaffPayItemsReplaceSchema, 'StaffPayItemsReplace'),
  AnnouncementCreate: fromZod(AnnouncementCreateSchema, 'AnnouncementCreate'),
  AnnouncementPatch: fromZod(AnnouncementPatchSchema, 'AnnouncementPatch'),
  PortalGuardianAccess: fromZod(PortalGuardianAccessSchema, 'PortalGuardianAccess'),
  PortalStudentAccess: fromZod(PortalStudentAccessSchema, 'PortalStudentAccess'),
  PortalLibraryRequestCreate: fromZod(PortalLibraryRequestCreateSchema, 'PortalLibraryRequestCreate'),
  PortalLibraryTitleCreate: fromZod(PortalLibraryTitleCreateSchema, 'PortalLibraryTitleCreate'),
  DocumentUploadMeta: fromZod(DocumentUploadMetaSchema, 'DocumentUploadMeta'),
  ImportCommit: fromZod(ImportCommitSchema, 'ImportCommit'),
  ImportMapping: fromZod(ImportMappingSchema, 'ImportMapping'),
  PlatformEmailTemplateCreate: fromZod(
    PlatformEmailTemplateCreateSchema,
    'PlatformEmailTemplateCreate',
  ),
  PlatformEmailTemplateUpdate: fromZod(
    PlatformEmailTemplateUpdateSchema,
    'PlatformEmailTemplateUpdate',
  ),
  PlatformEmailTemplatePreview: fromZod(
    PlatformEmailTemplatePreviewSchema,
    'PlatformEmailTemplatePreview',
  ),
  PaymentSetupBank: fromZod(PaymentSetupBankObjectSchema, 'PaymentSetupBank'),
  PaymentSetupRequest: fromZod(PaymentSetupRequestObjectSchema, 'PaymentSetupRequest'),
  PaymentSetupAct: fromZod(PaymentSetupActObjectSchema, 'PaymentSetupAct'),
  PerformanceSettingsPatch: fromZod(PerformanceSettingsPatchSchema, 'PerformanceSettingsPatch'),
  PerformanceExportQuery: fromZod(PerformanceExportQuerySchema, 'PerformanceExportQuery'),
  PlatformMessagingUpsert: fromZod(PlatformMessagingUpsertSchema, 'PlatformMessagingUpsert'),
  SmsOutboxTestSend: fromZod(SmsOutboxTestSendSchema, 'SmsOutboxTestSend'),
  PushDeviceRegister: fromZod(PushDeviceRegisterSchema, 'PushDeviceRegister'),
  PushOutboxTestSend: fromZod(PushOutboxTestSendSchema, 'PushOutboxTestSend'),
  PaystackSettingsUpsert: fromZod(PaystackSettingsUpsertSchema, 'PaystackSettingsUpsert'),
  FamilyFeeCheckout: fromZod(FamilyFeeCheckoutSchema, 'FamilyFeeCheckout'),
  FamilyPinCheckout: fromZod(FamilyPinCheckoutSchema, 'FamilyPinCheckout'),
};

/** Map METHOD path → request body component schema name (when a Zod contract exists). */
export const requestBodySchemaByOperation: Record<string, string> = {
  'POST /api/v1/onboarding/schools': 'ProvisionSchoolRequest',
  'POST /api/v1/auth/session': 'SchoolLoginRequest',
  'POST /api/v1/auth/password-reset/request': 'PasswordResetRequest',
  'POST /api/v1/auth/password-reset/confirm': 'PasswordResetConfirm',
  'POST /api/v1/platform/auth/password-reset/request': 'PasswordResetRequest',
  'POST /api/v1/platform/auth/password-reset/confirm': 'PasswordResetConfirm',
  'POST /api/v1/auth/password': 'SchoolPasswordChange',
  'POST /api/v1/auth/mfa/enroll/confirm': 'MfaEnrollConfirm',
  'POST /api/v1/auth/mfa/challenge': 'MfaChallengeTotp',
  'POST /api/v1/auth/mfa/challenge/recovery': 'MfaChallengeRecovery',
  'POST /api/v1/auth/mfa/admin/reset': 'MfaAdminReset',
  'POST /api/v1/platform/auth/session': 'PlatformLoginRequest',
  'POST /api/v1/platform/auth/bootstrap': 'PlatformBootstrapRequest',
  'POST /api/v1/platform/auth/mfa/enroll/confirm': 'MfaEnrollConfirm',
  'POST /api/v1/platform/auth/mfa/challenge': 'MfaChallengeTotp',
  'POST /api/v1/platform/auth/mfa/challenge/recovery': 'MfaChallengeRecovery',
  'POST /api/v1/platform/auth/mfa/admin/reset': 'MfaAdminReset',
  'POST /api/v1/platform/support-grants': 'SupportGrantCreate',
  'POST /api/v1/platform/support-grants/{grantId}/revoke': 'SupportGrantRevoke',
  'POST /api/v1/platform/support-grants/{grantId}/retrospective-review':
    'SupportGrantRetrospectiveReview',
  'POST /api/v1/platform/support-grants/assert': 'SupportGrantAssert',
  'POST /api/v1/platform/messaging-settings': 'PlatformMessagingUpsert',
  'POST /api/v1/platform/sms-outbox/test-send': 'SmsOutboxTestSend',
  'POST /api/v1/platform/push-outbox/test-send': 'PushOutboxTestSend',
  'POST /api/v1/push/devices': 'PushDeviceRegister',
  'POST /api/v1/platform/paystack-settings': 'PaystackSettingsUpsert',
  'POST /api/v1/portal/children/{studentId}/fee-checkout': 'FamilyFeeCheckout',
  'POST /api/v1/portal/children/{studentId}/pin-checkout': 'FamilyPinCheckout',
  'POST /api/v1/platform/email-templates': 'PlatformEmailTemplateCreate',
  'PATCH /api/v1/platform/email-templates/{id}': 'PlatformEmailTemplateUpdate',
  'POST /api/v1/platform/email-templates/{id}/preview': 'PlatformEmailTemplatePreview',
  'PATCH /api/v1/school/profile': 'SchoolProfilePatch',
  'POST /api/v1/school/campuses': 'CampusCreate',
  'PATCH /api/v1/school/campuses/{campusId}': 'CampusPatch',
  'POST /api/v1/school/class-arms': 'ClassArmCreate',
  'PATCH /api/v1/school/class-arms/{armId}': 'ClassArmPatch',
  'POST /api/v1/school/academic-years': 'AcademicYearCreate',
  'POST /api/v1/school/grade-levels': 'GradeLevelCreate',
  'POST /api/v1/school/classes': 'ClassGroupCreate',
  'POST /api/v1/school/academic-terms': 'AcademicTermCreate',
  'PATCH /api/v1/school/academic-terms/{termId}': 'AcademicTermPatch',
  'POST /api/v1/school/subjects': 'SubjectCreate',
  'PATCH /api/v1/school/subjects/{subjectId}': 'SubjectPatch',
  'POST /api/v1/school/class-subject-offerings': 'ClassSubjectOfferingCreate',
  'POST /api/v1/admissions/applications': 'ApplicationCreate',
  'PATCH /api/v1/admissions/applications/{applicationId}': 'ApplicationPatch',
  'POST /api/v1/admissions/applications/{applicationId}/decision': 'ApplicationDecision',
  'POST /api/v1/admissions/applications/{applicationId}/enrol': 'EnrolApplication',
  'POST /api/v1/students': 'StudentCreate',
  'PATCH /api/v1/students/{studentId}': 'StudentPatch',
  'POST /api/v1/students/{studentId}/guardians': 'GuardianInput',
  'PUT /api/v1/attendance/sessions': 'AttendanceSave',
  'PUT /api/v1/attendance/subject-period/sessions': 'SubjectAttendanceSave',
  'POST /api/v1/staff': 'StaffCreate',
  'POST /api/v1/staff/invitations': 'StaffInviteCreate',
  'POST /api/v1/auth/staff-invite/consume': 'StaffInviteConsume',
  'POST /api/v1/messaging/threads': 'ChatThreadCreate',
  'PATCH /api/v1/notifications/quiet-hours': 'QuietHoursPatch',
  'PATCH /api/v1/school/control-centre/quiet-hours': 'QuietHoursPatch',
  'PATCH /api/v1/staff/{staffId}': 'StaffPatch',
  'PATCH /api/v1/portal/staff': 'StaffSelfPatch',
  'POST /api/v1/medics/stock': 'MedicsStockCreate',
  'POST /api/v1/medics/stock/{itemId}/move': 'MedicsStockMove',
  'POST /api/v1/medics/excuses': 'MedicsExcuseCreate',
  'PUT /api/v1/staff/{staffId}/pay-items': 'StaffPayItemsReplace',
  'POST /api/v1/form-teacher-assignments': 'FormTeacherCreate',
  'PATCH /api/v1/form-teacher-assignments/{assignmentId}': 'AssignmentPatch',
  'POST /api/v1/teaching-assignments': 'TeachingCreate',
  'PATCH /api/v1/teaching-assignments/{assignmentId}': 'AssignmentPatch',
  'POST /api/v1/assessments': 'AssessmentCreate',
  'PATCH /api/v1/assessments/{assessmentId}': 'AssessmentPatch',
  'PUT /api/v1/assessments/{assessmentId}/scores': 'AssessmentScoresSave',
  'POST /api/v1/results/drafts': 'ResultDraftCreate',
  'POST /api/v1/results/{snapshotId}/supersede': 'ResultSupersede',
  'PATCH /api/v1/results/{snapshotId}/comment': 'ResultComment',
  'POST /api/v1/results/transcripts': 'TranscriptIssue',
  'POST /api/v1/documents/templates': 'DocumentTemplateSave',
  'PUT /api/v1/documents/templates/{templateId}': 'DocumentTemplateSave',
  'POST /api/v1/timesheet/rooms': 'TeachingRoomCreate',
  'PUT /api/v1/timesheet/timetable/{timetableId}/slots': 'TimesheetSlotUpsert',
  'POST /api/v1/timetable/substitutions': 'TimetableSubstitutionCreate',
  'POST /api/v1/accounting/chart': 'ChartAccountCreate',
  'PATCH /api/v1/accounting/chart/{accountId}': 'ChartAccountPatch',
  'POST /api/v1/accounting/periods/{termId}/reopen': 'AccountingPeriodReopen',
  'POST /api/v1/accounting/cashbook': 'CashbookCreate',
  'POST /api/v1/accounting/cashbook/{reconId}/review': 'CashbookReview',
  'POST /api/v1/account/deletion-requests': 'DeletionRequestCreate',
  'PATCH /api/v1/school/control-centre/deletion-requests/{requestId}': 'DeletionRequestReview',
  'POST /api/v1/homework': 'HomeworkCreate',
  'PATCH /api/v1/homework/{taskId}': 'HomeworkPatch',
  'POST /api/v1/cbt/exams': 'CbtExamCreate',
  'PUT /api/v1/cbt/attempts/{attemptId}/answers': 'CbtAnswersSave',
  'POST /api/v1/hr/leave/types': 'LeaveTypeCreate',
  'PATCH /api/v1/hr/leave/types/{typeId}': 'LeaveTypePatch',
  'POST /api/v1/hr/leave/requests': 'LeaveRequestCreate',
  'POST /api/v1/hr/leave/requests/{requestId}/approve': 'LeaveDecide',
  'POST /api/v1/hr/leave/requests/{requestId}/reject': 'LeaveDecide',
  'POST /api/v1/store/assets': 'StoreAssetCreate',
  'PATCH /api/v1/store/assets/{assetId}': 'StoreAssetPatch',
  'POST /api/v1/store/assets/{assetId}/allocate': 'StoreAssetAllocate',
  'POST /api/v1/store/assets/{assetId}/dispose': 'StoreAssetDispose',
  'POST /api/v1/behaviour/incidents': 'BehaviourIncidentCreate',
  'POST /api/v1/behaviour/incidents/{incidentId}/assign': 'BehaviourAssign',
  'POST /api/v1/behaviour/incidents/{incidentId}/decide': 'BehaviourDecide',
  'POST /api/v1/behaviour/incidents/{incidentId}/followups': 'BehaviourFollowupCreate',
  'PATCH /api/v1/websites/pages/{pageId}': 'WebsitePagePatch',
  'PATCH /api/v1/websites/seo': 'WebsiteSeoPatch',
  'POST /api/v1/fees/schedules': 'FeeScheduleCreate',
  'PATCH /api/v1/fees/schedules/{scheduleId}': 'FeeSchedulePatch',
  'POST /api/v1/fees/invoices': 'InvoiceGenerate',
  'POST /api/v1/fees/invoices/{invoiceId}/void': 'InvoiceVoid',
  'POST /api/v1/payments': 'PaymentCreate',
  'POST /api/v1/payments/{paymentId}/reverse': 'PaymentReverse',
  'POST /api/v1/payments/{paymentId}/refunds': 'PaymentRefund',
  'POST /api/v1/payroll/periods': 'PayPeriodCreate',
  'POST /api/v1/payroll/runs': 'PayrollRunCreate',
  'POST /api/v1/payroll/entries': 'PayrollEntryCreate',
  'POST /api/v1/payroll/advances': 'PayrollAdvanceCreate',
  'PATCH /api/v1/payroll/advances/{advanceId}': 'PayrollAdvancePatch',
  'PATCH /api/v1/payroll/runs/{runId}/lines/{lineId}': 'PayrollLinePatch',
  'POST /api/v1/announcements': 'AnnouncementCreate',
  'PATCH /api/v1/announcements/{announcementId}': 'AnnouncementPatch',
  'POST /api/v1/portal/access/guardian': 'PortalGuardianAccess',
  'POST /api/v1/portal/access/student': 'PortalStudentAccess',
  'POST /api/v1/portal/children/{studentId}/library-requests': 'PortalLibraryRequestCreate',
  'POST /api/v1/portal/library/catalog': 'PortalLibraryTitleCreate',
  'POST /api/v1/imports/{jobId}/commit': 'ImportCommit',
  'POST /api/v1/imports/{jobId}/mapping': 'ImportMapping',
  'PUT /api/v1/school/payment-setup/bank': 'PaymentSetupBank',
  'POST /api/v1/school/payment-setup/request': 'PaymentSetupRequest',
  'POST /api/v1/platform/cc/payment-setup-requests/{requestId}/act': 'PaymentSetupAct',
  'PATCH /api/v1/performance/settings': 'PerformanceSettingsPatch',
};
