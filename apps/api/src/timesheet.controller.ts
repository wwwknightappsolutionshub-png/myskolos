import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  accountHasRole,
  createClassTimetable,
  createTeachingRoom,
  deleteClassTimetable,
  getBellSchedule,
  getClassTimetable,
  listTeachingRooms,
  saveBellSchedule,
  setTimetableStatus,
  upsertTimetableSlot,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';

@Controller('timesheet')
export class TimesheetController {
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

  private async requireAdmin(client: Parameters<typeof accountHasRole>[0], accountId: string) {
    const ok = await accountHasRole(client, accountId, 'school_admin');
    if (!ok) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  }

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get('rooms')
  async listRooms(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const rooms = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return listTeachingRooms(c);
      });
      return { tenantId: principal.tenantId, rooms };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('rooms')
  @HttpCode(201)
  async createRoom(
    @Req() req: Request,
    @Body() body: { name?: string; code?: string; capacity?: number | null },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const room = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return createTeachingRoom(c, principal.accountId, {
          name: String(body.name ?? ''),
          code: String(body.code ?? ''),
          capacity: body.capacity ?? null,
        });
      });
      return { tenantId: principal.tenantId, room };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('bell-schedule')
  async getBell(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const schedule = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return getBellSchedule(c);
      });
      return { tenantId: principal.tenantId, schedule };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('bell-schedule')
  async putBell(
    @Req() req: Request,
    @Body()
    body: {
      weekDays?: number[];
      periods?: Array<{
        id?: string;
        name?: string;
        kind?: string;
        startsAt?: string;
        endsAt?: string;
      }>;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const schedule = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return saveBellSchedule(c, principal.accountId, {
          weekDays: Array.isArray(body.weekDays) ? body.weekDays.map(Number) : [],
          periods: (body.periods ?? []).map((p) => ({
            ...(p.id ? { id: String(p.id) } : {}),
            name: String(p.name ?? ''),
            kind: String(p.kind ?? 'lesson'),
            startsAt: String(p.startsAt ?? ''),
            endsAt: String(p.endsAt ?? ''),
          })),
        });
      });
      return { tenantId: principal.tenantId, schedule };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('timetable')
  async getTimetable(
    @Req() req: Request,
    @Query('classGroupId') classGroupId: string | undefined,
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('termId') termId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return getClassTimetable(c, {
          classGroupId: String(classGroupId ?? ''),
          academicYearId: String(academicYearId ?? ''),
          termId: termId ? String(termId) : null,
        });
      });
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('timetable')
  @HttpCode(201)
  async createTimetable(
    @Req() req: Request,
    @Body()
    body: {
      classGroupId?: string;
      academicYearId?: string;
      termId?: string | null;
      mode?: 'empty' | 'copy_year';
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const timetable = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return createClassTimetable(c, principal.accountId, {
          classGroupId: String(body.classGroupId ?? ''),
          academicYearId: String(body.academicYearId ?? ''),
          termId: body.termId ? String(body.termId) : null,
          mode: body.mode === 'copy_year' ? 'copy_year' : 'empty',
        });
      });
      return { tenantId: principal.tenantId, timetable };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Delete('timetable/:timetableId')
  @HttpCode(204)
  async deleteTimetable(
    @Req() req: Request,
    @Param('timetableId') timetableId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        await deleteClassTimetable(c, principal.accountId, timetableId);
      });
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('timetable/:timetableId/slots')
  async putSlot(
    @Req() req: Request,
    @Param('timetableId') timetableId: string,
    @Body()
    body: {
      bellPeriodId?: string;
      weekday?: number;
      activityLabel?: string | null;
      subjectId?: string | null;
      staffProfileId?: string | null;
      roomId?: string | null;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const timetable = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return upsertTimetableSlot(c, principal.accountId, {
          timetableId,
          bellPeriodId: String(body.bellPeriodId ?? ''),
          weekday: Number(body.weekday),
          activityLabel: body.activityLabel === undefined ? null : body.activityLabel,
          subjectId: body.subjectId ?? null,
          staffProfileId: body.staffProfileId ?? null,
          roomId: body.roomId ?? null,
        });
      });
      return { tenantId: principal.tenantId, timetable };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('timetable/:timetableId/publish')
  @HttpCode(200)
  async publish(
    @Req() req: Request,
    @Param('timetableId') timetableId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const timetable = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return setTimetableStatus(c, principal.accountId, timetableId, 'published');
      });
      return { tenantId: principal.tenantId, timetable };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('timetable/:timetableId/unpublish')
  @HttpCode(200)
  async unpublish(
    @Req() req: Request,
    @Param('timetableId') timetableId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const timetable = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return setTimetableStatus(c, principal.accountId, timetableId, 'draft');
      });
      return { tenantId: principal.tenantId, timetable };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
