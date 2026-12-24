import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { AuthController } from './auth.controller.js';
import { PlatformController } from './platform.controller.js';
import { PlatformCcController } from './platform-cc.controller.js';
import { PlatformAuthController } from './platform-auth.controller.js';
import { OnboardingController } from './onboarding.controller.js';
import { SchoolController } from './school.controller.js';
import { SchoolControlController } from './school-control.controller.js';
import { CampusesController } from './campuses.controller.js';
import { AcademicsController } from './academics.controller.js';
import { AdmissionsController } from './admissions.controller.js';
import { StudentsController } from './students.controller.js';
import { PupilsIdController } from './pupils-id.controller.js';
import { StaffIdController } from './staff-id.controller.js';
import { PaymentSetupController } from './payment-setup.controller.js';
import { PaystackController } from './paystack.controller.js';
import { PlatformPaymentGatewaysController } from './platform-payment-gateways.controller.js';
import { PlatformPaymentSetupController } from './platform-payment-setup.controller.js';
import { TimesheetController } from './timesheet.controller.js';
import { TimetableController } from './timetable.controller.js';
import { TeachingSchemesController } from './teaching-schemes.controller.js';
import { QuestionArchiveController } from './question-archive.controller.js';
import { ExamPapersController } from './exam-papers.controller.js';
import { TrainersGuidesController } from './trainers-guides.controller.js';
import { AttendanceController } from './attendance.controller.js';
import { HomeworkController } from './homework.controller.js';
import { CbtController } from './cbt.controller.js';
import { HrLeaveController } from './hr-leave.controller.js';
import { BehaviourController } from './behaviour.controller.js';
import { WebsitesController } from './websites.controller.js';
import { PublicWebsiteController } from './public-website.controller.js';
import { PublicMarketingController } from './public-marketing.controller.js';
import { MarketingIngestController } from './marketing-ingest.controller.js';
import { StaffController } from './staff.controller.js';
import {
  FormTeacherAssignmentsController,
  TeachingAssignmentsController,
} from './assignments.controller.js';
import { AssessmentsController } from './assessments.controller.js';
import { ResultsController } from './results.controller.js';
import { FeesController } from './fees.controller.js';
import { LedgerController } from './ledger.controller.js';
import { AccountingController } from './accounting.controller.js';
import { AccountDeletionController } from './account-deletion.controller.js';
import { PayrollController } from './payroll.controller.js';
import { AnnouncementsController } from './announcements.controller.js';
import { MessagingController } from './messaging.controller.js';
import { PushController } from './push.controller.js';
import { PlatformMessagingController } from './platform-messaging.controller.js';
import { ProviderIntegrationsController } from './provider-integrations.controller.js';
import { PortalsController } from './portals.controller.js';
import { DocumentsController } from './documents.controller.js';
import { ImportsController } from './imports.controller.js';
import { ReportsController } from './reports.controller.js';
import { PerformanceController } from './performance.controller.js';
import { TransportController } from './transport.controller.js';
import { TransportGateController } from './transport-gate.controller.js';
import { HostelsController } from './hostels.controller.js';
import { StoreController } from './store.controller.js';
import { MedicsController } from './medics.controller.js';
import { CalendarController } from './calendar.controller.js';
import { SupportHelpController } from './support-help.controller.js';
import { GradeLogbookController } from './grade-logbook.controller.js';
import { TenantModule } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { RequireSchoolSessionGuard } from './school-auth.guard.js';
import { OnboardingReminderScheduler } from './onboarding-reminder.scheduler.js';
import { WeeklyUpdatesScheduler } from './weekly-updates.scheduler.js';
import { QuietHoursScheduler } from './quiet-hours.scheduler.js';

@Module({
  imports: [TenantModule],
  controllers: [
    HealthController,
    AuthController,
    PlatformAuthController,
    PlatformController,
    PlatformCcController,
    PlatformPaymentSetupController,
    PlatformPaymentGatewaysController,
    OnboardingController,
    SchoolController,
    SchoolControlController,
    PaymentSetupController,
    PaystackController,
    CampusesController,
    AcademicsController,
    AdmissionsController,
    StudentsController,
    PupilsIdController,
    StaffIdController,
    TimesheetController,
    TimetableController,
    TeachingSchemesController,
    QuestionArchiveController,
    ExamPapersController,
    TrainersGuidesController,
    AttendanceController,
    HomeworkController,
    CbtController,
    HrLeaveController,
    BehaviourController,
    WebsitesController,
    PublicWebsiteController,
    PublicMarketingController,
    MarketingIngestController,
    StaffController,
    FormTeacherAssignmentsController,
    TeachingAssignmentsController,
    AssessmentsController,
    ResultsController,
    GradeLogbookController,
    FeesController,
    LedgerController,
    AccountingController,
    AccountDeletionController,
    PayrollController,
    AnnouncementsController,
    MessagingController,
    PushController,
    PlatformMessagingController,
    ProviderIntegrationsController,
    PortalsController,
    DocumentsController,
    ImportsController,
    ReportsController,
    PerformanceController,
    TransportController,
    TransportGateController,
    HostelsController,
    StoreController,
    MedicsController,
    CalendarController,
    SupportHelpController,
  ],
  providers: [
    SchoolSessionService,
    { provide: SCHOOL_SESSION, useExisting: SchoolSessionService },
    RequireSchoolSessionGuard,
    OnboardingReminderScheduler,
    WeeklyUpdatesScheduler,
    QuietHoursScheduler,
  ],
})
export class AppModule {}

