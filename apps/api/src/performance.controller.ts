import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  PerformanceExportQuerySchema,
  PerformanceSettingsPatchSchema,
  PerformanceTermQuerySchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  exportPerformanceReport,
  getPerformanceSettings,
  listPerformanceContext,
  performanceAcademic,
  performanceAttendance,
  performanceEnrolment,
  performanceRecording,
  updatePerformanceSettings,
  CUSTOM_REPORT_FIELDS,
  buildCustomReport,
  type CustomReportTemplate,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { RequireSchoolSessionGuard } from './school-auth.guard.js';
import { applyPrivateDownloadHeaders, rejectRangeRequests } from './transfer-security.js';

@Controller('performance')
@UseGuards(RequireSchoolSessionGuard)
export class PerformanceController {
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

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw new ForbiddenException({
      code: 'PERFORMANCE_UNAVAILABLE',
      message: 'Unable to load this report',
    });
  }

  @Get('context')
  async context(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const context = await this.connections.withTenantClient(record, (c) =>
        listPerformanceContext(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...context };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('recording')
  async recording(
    @Req() req: Request,
    @Query() query: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PerformanceTermQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'academicTermId is required' });
    }
    try {
      const snapshot = await this.connections.withTenantClient(record, (c) =>
        performanceRecording(
          c,
          principal.accountId,
          parsed.data.academicTermId,
          parsed.data.view === 'teachers' ? 'teachers' : 'school',
          parsed.data.category ?? 'all',
        ),
      );
      return { tenantId: principal.tenantId, snapshot };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('academic')
  async academic(
    @Req() req: Request,
    @Query() query: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PerformanceTermQuerySchema.pick({ academicTermId: true }).safeParse(query);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'academicTermId is required' });
    }
    try {
      const snapshot = await this.connections.withTenantClient(record, (c) =>
        performanceAcademic(c, principal.accountId, parsed.data.academicTermId),
      );
      return { tenantId: principal.tenantId, snapshot };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('attendance')
  async attendance(
    @Req() req: Request,
    @Query() query: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PerformanceTermQuerySchema.pick({ academicTermId: true }).safeParse(query);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'academicTermId is required' });
    }
    try {
      const snapshot = await this.connections.withTenantClient(record, (c) =>
        performanceAttendance(c, principal.accountId, parsed.data.academicTermId),
      );
      return { tenantId: principal.tenantId, snapshot };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('enrolment')
  async enrolment(
    @Req() req: Request,
    @Query() query: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PerformanceTermQuerySchema.pick({ academicTermId: true }).safeParse(query);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'academicTermId is required' });
    }
    try {
      const snapshot = await this.connections.withTenantClient(record, (c) =>
        performanceEnrolment(c, principal.accountId, parsed.data.academicTermId),
      );
      return { tenantId: principal.tenantId, snapshot };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('export')
  async exportReport(
    @Req() req: Request,
    @Res() res: Response,
    @Query() query: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PerformanceExportQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ForbiddenException({
        code: 'VALIDATION_ERROR',
        message: 'academicTermId, tab and format are required',
      });
    }
    try {
      const file = await this.connections.withTenantClient(record, (c) =>
        exportPerformanceReport(c, principal.accountId, parsed.data),
      );
      applyPrivateDownloadHeaders(res, {
        contentType: file.contentType,
        filename: file.filename,
      });
      res.status(200).send(file.body);
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('settings')
  async settings(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const settings = await this.connections.withTenantClient(record, (c) =>
        getPerformanceSettings(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...settings };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('custom/fields')
  async customReportFields(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    await this.tenantFor(req, forwardedHost);
    return { fields: CUSTOM_REPORT_FIELDS };
  }

  @Post('custom/build')
  @HttpCode(200)
  async customReportBuild(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const payload = body as {
      template?: CustomReportTemplate;
      fields?: string[];
      academicYearId?: string;
      classGroupId?: string | null;
    };
    try {
      const report = await this.connections.withTenantClient(record, (c) =>
        buildCustomReport(c, principal.accountId, {
          template: payload.template ?? 'attendance_enrolment',
          fields: Array.isArray(payload.fields) ? payload.fields : [],
          academicYearId: String(payload.academicYearId ?? ''),
          classGroupId: payload.classGroupId ?? null,
        }),
      );
      return { tenantId: principal.tenantId, report };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('settings')
  @HttpCode(200)
  async patchSettings(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PerformanceSettingsPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid attendance settings' });
    }
    try {
      const settings = await this.connections.withTenantClient(record, (c) =>
        updatePerformanceSettings(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...settings };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
