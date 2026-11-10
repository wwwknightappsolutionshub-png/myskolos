import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Param,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { SubjectAttendanceSaveSchema } from '@myskolos/contracts';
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
    @Body()
    body: {
      classGroupId?: string;
      date?: string;
      teacherComment?: string | null;
      records?: Array<{ studentId?: string; status?: string }>;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const register = await this.connections.withTenantClient(record, async (c) => {
        await assertCanManageClassRegister(
          c,
          principal.accountId,
          String(body.classGroupId ?? ''),
          String(body.date ?? ''),
        );
        return saveAttendanceRegister(c, principal.accountId, {
          classGroupId: String(body.classGroupId ?? ''),
          date: String(body.date ?? ''),
          teacherComment: body.teacherComment ?? null,
          records: (body.records ?? []).map((r) => ({
            studentId: String(r.studentId ?? ''),
            status: String(r.status ?? ''),
          })),
        });
      });
      return { tenantId: principal.tenantId, register };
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
