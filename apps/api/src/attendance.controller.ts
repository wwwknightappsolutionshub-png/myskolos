import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Inject,
  Param,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { AttendanceSaveSchema, SubjectAttendanceSaveSchema } from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  accountHasRole,
  assertCanManageClassRegister,
  assertCanReadStudentAttendanceHistory,
  getAttendanceRegister,
  getStudentAttendanceHistory,
  getSubjectAttendanceRegister,
  listAttendanceClasses,
  listSubjectPeriodOfferings,
  saveAttendanceRegister,
  saveSubjectAttendanceRegister,
  attendanceRegisterSummary,
  attendanceRegisterTrends,
  attendanceBySubjectPeriod,
  absenceReasonAnalytics,
  renderAbsenceReasonCsv,
  attendanceSchoolTrends,
  attendanceWeekdayProfile,
  attendanceClassComparisons,
  type TrendGranularity,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';

@Controller('attendance')
export class AttendanceController {
  constructor(
    @Inject(SCHOOL_SESSION) private readonly sessions: SchoolSessionService,
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
  ) {}

  private async tenantFor(req: Request, forwardedHost?: string) {
    const principal = await this.sessions.requirePrincipal(req, forwardedHost);
    const record = await this.registry.resolveActiveByHost(principal.tenantHost);
    if (record.id !== principal.tenantId) {
      throw new ForbiddenException({ code: 'TENANT_MISMATCH' });
    }
    return { principal, record };
  }

  private async requireRegisterReader(
    client: Parameters<typeof accountHasRole>[0],
    accountId: string,
  ) {
    const admin = await accountHasRole(client, accountId, 'school_admin');
    const teacher = await accountHasRole(client, accountId, 'teacher');
    if (!admin && !teacher) {
      throw new TenantAccessError(
        'REGISTER_SCOPE_REQUIRED',
        'Daily registers require school_admin or an active form-teacher assignment',
      );
    }
  }

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get('classes')
  async classes(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const classes = await this.connections.withTenantClient(record, async (c) => {
        await this.requireRegisterReader(c, principal.accountId);
        return listAttendanceClasses(c, principal.accountId);
      });
      return { tenantId: principal.tenantId, classes };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('sessions')
  async getSession(
    @Req() req: Request,
    @Query('classGroupId') classGroupId: string | undefined,
    @Query('date') date: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const register = await this.connections.withTenantClient(record, async (c) => {
        await assertCanManageClassRegister(
          c,
          principal.accountId,
          String(classGroupId ?? ''),
          String(date ?? ''),
        );
        return getAttendanceRegister(c, String(classGroupId ?? ''), String(date ?? ''));
      });
      return { tenantId: principal.tenantId, register };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('sessions')
  async saveSession(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = AttendanceSaveSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'ATTENDANCE_INVALID', message: 'Register payload is invalid' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const register = await this.connections.withTenantClient(record, async (c) => {
        await assertCanManageClassRegister(
          c,
          principal.accountId,
          parsed.data.classGroupId,
          parsed.data.date,
        );
        return saveAttendanceRegister(c, principal.accountId, {
          classGroupId: parsed.data.classGroupId,
          date: parsed.data.date,
          teacherComment: parsed.data.teacherComment ?? null,
          records: parsed.data.records.map((r) => ({
            studentId: r.studentId,
            status: r.status,
            absenceReason: r.absenceReason ?? null,
            absenceAuthorised: r.absenceAuthorised ?? null,
          })),
        });
      });
      return { tenantId: principal.tenantId, register };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('analytics/summary')
  async analyticsSummary(
    @Req() req: Request,
    @Query('classGroupId') classGroupId: string | undefined,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const summary = await this.connections.withTenantClient(record, (c) =>
        attendanceRegisterSummary(c, principal.accountId, String(classGroupId ?? ''), String(from ?? ''), String(to ?? '')),
      );
      return { tenantId: principal.tenantId, summary };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('analytics/trends')
  async analyticsTrends(
    @Req() req: Request,
    @Query('classGroupId') classGroupId: string | undefined,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Query('granularity') granularity: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const gran: TrendGranularity =
      granularity === 'week' ? 'week' : granularity === 'month' ? 'month' : 'day';
    try {
      const trends = await this.connections.withTenantClient(record, (c) =>
        attendanceRegisterTrends(
          c,
          principal.accountId,
          String(classGroupId ?? ''),
          String(from ?? ''),
          String(to ?? ''),
          gran,
        ),
      );
      return { tenantId: principal.tenantId, trends };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('analytics/absence-reasons.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="absence-reasons.csv"')
  async analyticsAbsenceReasonsCsv(
    @Req() req: Request,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const report = await this.connections.withTenantClient(record, (c) =>
        absenceReasonAnalytics(c, principal.accountId, String(from ?? ''), String(to ?? '')),
      );
      return renderAbsenceReasonCsv(report);
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('analytics/absence-reasons')
  async analyticsAbsenceReasons(
    @Req() req: Request,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const report = await this.connections.withTenantClient(record, (c) =>
        absenceReasonAnalytics(c, principal.accountId, String(from ?? ''), String(to ?? '')),
      );
      return { tenantId: principal.tenantId, report };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('analytics/school-trends')
  async analyticsSchoolTrends(
    @Req() req: Request,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Query('granularity') granularity: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const gran: TrendGranularity =
      granularity === 'week' ? 'week' : granularity === 'month' ? 'month' : 'day';
    try {
      const trends = await this.connections.withTenantClient(record, (c) =>
        attendanceSchoolTrends(c, principal.accountId, String(from ?? ''), String(to ?? ''), gran),
      );
      return { tenantId: principal.tenantId, trends };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('analytics/weekday-profile')
  async analyticsWeekdayProfile(
    @Req() req: Request,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const profile = await this.connections.withTenantClient(record, (c) =>
        attendanceWeekdayProfile(c, principal.accountId, String(from ?? ''), String(to ?? '')),
      );
      return { tenantId: principal.tenantId, profile };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('analytics/class-comparison')
  async analyticsClassComparison(
    @Req() req: Request,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const comparison = await this.connections.withTenantClient(record, (c) =>
        attendanceClassComparisons(c, principal.accountId, String(from ?? ''), String(to ?? '')),
      );
      return { tenantId: principal.tenantId, comparison };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('analytics/by-subject')
  async analyticsBySubject(
    @Req() req: Request,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Query('classGroupId') classGroupId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const report = await this.connections.withTenantClient(record, (c) =>
        attendanceBySubjectPeriod(
          c,
          principal.accountId,
          String(from ?? ''),
          String(to ?? ''),
          classGroupId || undefined,
        ),
      );
      return { tenantId: principal.tenantId, report };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('subject-period/offerings')
  async subjectOfferings(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const payload = await this.connections.withTenantClient(record, async (c) => {
        await this.requireRegisterReader(c, principal.accountId);
        return listSubjectPeriodOfferings(c, principal.accountId);
      });
      return { tenantId: principal.tenantId, ...payload };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('subject-period/sessions')
  async getSubjectSession(
    @Req() req: Request,
    @Query('offeringId') offeringId: string | undefined,
    @Query('date') date: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const register = await this.connections.withTenantClient(record, (c) =>
        getSubjectAttendanceRegister(c, principal.accountId, String(offeringId ?? ''), String(date ?? '')),
      );
      return { tenantId: principal.tenantId, register };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('subject-period/sessions')
  async saveSubjectSession(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = SubjectAttendanceSaveSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid subject-period register' });
    }
    try {
      const register = await this.connections.withTenantClient(record, (c) =>
        saveSubjectAttendanceRegister(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, register };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('students/:studentId/history')
  async history(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, async (c) => {
        const scope = await assertCanReadStudentAttendanceHistory(
          c,
          principal.accountId,
          studentId,
        );
        return getStudentAttendanceHistory(c, studentId, scope.filterClassIds);
      });
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
