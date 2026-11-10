import {
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  AttendanceReportQuerySchema,
  EnrolmentReportQuerySchema,
  FeesReportQuerySchema,
  ResultsReportQuerySchema,
  StaffReportQuerySchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  attendanceReport,
  buildAttendanceCsv,
  buildEnrolmentCsv,
  buildFeesCsv,
  buildResultsCsv,
  buildStaffCsv,
  enrolmentReport,
  feesReport,
  listReportCapabilities,
  reportExportFilename,
  resultsReport,
  staffReport,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { RequireSchoolSessionGuard } from './school-auth.guard.js';
import { applyPrivateDownloadHeaders, rejectRangeRequests } from './transfer-security.js';

@Controller('reports')
@UseGuards(RequireSchoolSessionGuard)
export class ReportsController {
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
    throw err;
  }

  private sendCsv(res: Response, filename: string, body: string): void {
    applyPrivateDownloadHeaders(res, {
      contentType: 'text/csv; charset=utf-8',
      filename,
    });
    res.status(200).send(body);
  }

  @Get()
  async catalog(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const reports = await this.connections.withTenantClient(record, (c) =>
        listReportCapabilities(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, reports };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('enrolment')
  async enrolmentJson(
    @Req() req: Request,
    @Query() query: Record<string, string>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = EnrolmentReportQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'REPORT_QUERY_INVALID', message: 'Invalid filters' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const report = await this.connections.withTenantClient(record, (c) =>
        enrolmentReport(c, principal.accountId, parsed.data, { format: 'json' }),
      );
      return { tenantId: principal.tenantId, report };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('enrolment.csv')
  async enrolmentCsv(
    @Req() req: Request,
    @Res() res: Response,
    @Query() query: Record<string, string>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const parsed = EnrolmentReportQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'REPORT_QUERY_INVALID', message: 'Invalid filters' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const report = await this.connections.withTenantClient(record, (c) =>
        enrolmentReport(c, principal.accountId, parsed.data, { format: 'csv' }),
      );
      this.sendCsv(res, reportExportFilename('enrolment'), buildEnrolmentCsv(report));
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('attendance')
  async attendanceJson(
    @Req() req: Request,
    @Query() query: Record<string, string>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = AttendanceReportQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'REPORT_QUERY_INVALID', message: 'Invalid filters' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const report = await this.connections.withTenantClient(record, (c) =>
        attendanceReport(c, principal.accountId, parsed.data, { format: 'json' }),
      );
      return { tenantId: principal.tenantId, report };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('attendance.csv')
  async attendanceCsv(
    @Req() req: Request,
    @Res() res: Response,
    @Query() query: Record<string, string>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const parsed = AttendanceReportQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'REPORT_QUERY_INVALID', message: 'Invalid filters' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const report = await this.connections.withTenantClient(record, (c) =>
        attendanceReport(c, principal.accountId, parsed.data, { format: 'csv' }),
      );
      this.sendCsv(res, reportExportFilename('attendance'), buildAttendanceCsv(report));
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('results')
  async resultsJson(
    @Req() req: Request,
    @Query() query: Record<string, string>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = ResultsReportQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'REPORT_QUERY_INVALID', message: 'Invalid filters' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const report = await this.connections.withTenantClient(record, (c) =>
        resultsReport(c, principal.accountId, parsed.data, { format: 'json' }),
      );
      return { tenantId: principal.tenantId, report };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('results.csv')
  async resultsCsv(
    @Req() req: Request,
    @Res() res: Response,
    @Query() query: Record<string, string>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const parsed = ResultsReportQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'REPORT_QUERY_INVALID', message: 'Invalid filters' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const report = await this.connections.withTenantClient(record, (c) =>
        resultsReport(c, principal.accountId, parsed.data, { format: 'csv' }),
      );
      this.sendCsv(res, reportExportFilename('results'), buildResultsCsv(report));
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('fees')
  async feesJson(
    @Req() req: Request,
    @Query() query: Record<string, string>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = FeesReportQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'REPORT_QUERY_INVALID', message: 'Invalid filters' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const report = await this.connections.withTenantClient(record, (c) =>
        feesReport(c, principal.accountId, parsed.data, { format: 'json' }),
      );
      return { tenantId: principal.tenantId, report };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('fees.csv')
  async feesCsv(
    @Req() req: Request,
    @Res() res: Response,
    @Query() query: Record<string, string>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const parsed = FeesReportQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'REPORT_QUERY_INVALID', message: 'Invalid filters' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const report = await this.connections.withTenantClient(record, (c) =>
        feesReport(c, principal.accountId, parsed.data, { format: 'csv' }),
      );
      this.sendCsv(res, reportExportFilename('fees'), buildFeesCsv(report));
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('staff')
  async staffJson(
    @Req() req: Request,
    @Query() query: Record<string, string>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = StaffReportQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'REPORT_QUERY_INVALID', message: 'Invalid filters' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const report = await this.connections.withTenantClient(record, (c) =>
        staffReport(c, principal.accountId, parsed.data, { format: 'json' }),
      );
      return { tenantId: principal.tenantId, report };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('staff.csv')
  async staffCsv(
    @Req() req: Request,
    @Res() res: Response,
    @Query() query: Record<string, string>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const parsed = StaffReportQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'REPORT_QUERY_INVALID', message: 'Invalid filters' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const report = await this.connections.withTenantClient(record, (c) =>
        staffReport(c, principal.accountId, parsed.data, { format: 'csv' }),
      );
      this.sendCsv(res, reportExportFilename('staff'), buildStaffCsv(report));
    } catch (err) {
      this.mapErr(err);
    }
  }
}
