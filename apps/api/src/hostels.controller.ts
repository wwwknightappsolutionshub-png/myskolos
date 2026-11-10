import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  InternalServerErrorException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  HostelBoarderAssignSchema,
  HostelCreateSchema,
  HostelHouseMasterAssignSchema,
  HostelIncidentCreateSchema,
  HostelLeaveOutCreateSchema,
  HostelLeaveOutPatchSchema,
  HostelPatchSchema,
  HostelRoomCreateSchema,
  HostelVisitorCreateSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  assertTenantPlanModule,
  TenantConnectionManager,
  TenantRegistry,
  addHostelRoom,
  assignBoarder,
  assignHouseMaster,
  checkoutHostelVisitor,
  createHostel,
  createHostelIncident,
  createHostelLeaveOut,
  createHostelVisitor,
  deleteHostel,
  getHostel,
  hostelContext,
  listBoarders,
  listHostelIncidents,
  listHostelLeaveOuts,
  listHostelPupils,
  listHostelVisitors,
  listHostels,
  listHostelOccupancy,
  listHouseMasters,
  patchHostel,
  patchHostelLeaveOut,
  searchHostelStaff,
  studentHostelView,
} from '@myskolos/db';
import type { Pool } from 'pg';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { RequireSchoolSessionGuard } from './school-auth.guard.js';
import { createLogger } from '@myskolos/observability';

const log = createLogger('hostels');

@Controller('hostels')
@UseGuards(RequireSchoolSessionGuard)
export class HostelsController {
  constructor(
    @Inject(SCHOOL_SESSION) private readonly sessions: SchoolSessionService,
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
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
    const pgCode =
      err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
    log.error({ err, pgCode }, 'hostel_request_failed');
    if (pgCode === '42P01') {
      throw new InternalServerErrorException({
        code: 'HOSTEL_SCHEMA_MISSING',
        message: 'Hostels is not installed on this school database. Apply school migrations, then retry.',
      });
    }
    throw new InternalServerErrorException({
      code: 'HOSTEL_UNAVAILABLE',
      message: 'Unable to complete this hostel request',
    });
  }

  @Get('context')
  async context(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const ctx = await this.connections.withTenantClient(record, (c) =>
        hostelContext(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...ctx };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('staff')
  async staff(
    @Req() req: Request,
    @Query('q') q: string | undefined,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const staff = await this.connections.withTenantClient(record, (c) =>
        searchHostelStaff(c, principal.accountId, q ?? ''),
      );
      return { tenantId: principal.tenantId, staff };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('house-masters')
  async houseMasters(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const houseMasters = await this.connections.withTenantClient(record, (c) =>
        listHouseMasters(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, houseMasters };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('house-masters')
  @HttpCode(201)
  async addHouseMaster(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = HostelHouseMasterAssignSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid house master' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const hostel = await this.connections.withTenantClient(record, (c) =>
        assignHouseMaster(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, hostel };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('occupancy')
  async occupancy(
    @Req() req: Request,
    @Query('academicTermId') academicTermId: string | undefined,
    @Headers('x-forwarded-host') host?: string,
  ) {
    if (!academicTermId) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'academicTermId is required' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const rooms = await this.connections.withTenantClient(record, (c) =>
        listHostelOccupancy(c, principal.accountId, academicTermId),
      );
      return { tenantId: principal.tenantId, rooms };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('boarders')
  async boarders(
    @Req() req: Request,
    @Query('genderFor') genderFor: 'boys' | 'girls' | undefined,
    @Query('academicTermId') academicTermId: string | undefined,
    @Query('hostelId') hostelId: string | undefined,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const boarders = await this.connections.withTenantClient(record, (c) =>
        listBoarders(c, principal.accountId, {
          ...(genderFor === 'boys' || genderFor === 'girls' ? { genderFor } : {}),
          ...(academicTermId ? { academicTermId } : {}),
          ...(hostelId ? { hostelId } : {}),
        }),
      );
      return { tenantId: principal.tenantId, boarders };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('pupils')
  async pupils(
    @Req() req: Request,
    @Query('academicYearId') academicYearId: string | undefined,
    @Headers('x-forwarded-host') host?: string,
  ) {
    if (!academicYearId) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'academicYearId is required' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const pupils = await this.connections.withTenantClient(record, (c) =>
        listHostelPupils(c, principal.accountId, academicYearId),
      );
      return { tenantId: principal.tenantId, pupils };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('incidents')
  async incidents(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const incidents = await this.connections.withTenantClient(record, (c) =>
        listHostelIncidents(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, incidents };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('incidents')
  @HttpCode(201)
  async addIncident(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = HostelIncidentCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid incident' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const incident = await this.connections.withTenantClient(record, (c) =>
        createHostelIncident(c, principal.accountId, {
          title: parsed.data.title,
          location: parsed.data.location,
          incidentDate: parsed.data.incidentDate,
          incidentTime: parsed.data.incidentTime,
          fatalityCode: parsed.data.fatalityCode,
          ...(parsed.data.hostelId ? { hostelId: parsed.data.hostelId } : {}),
          ...(parsed.data.supportNeeds ? { supportNeeds: parsed.data.supportNeeds } : {}),
          ...(parsed.data.otherComments ? { otherComments: parsed.data.otherComments } : {}),
        }),
      );
      return { tenantId: principal.tenantId, incident };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('visitors')
  async visitors(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const visitors = await this.connections.withTenantClient(record, (c) =>
        listHostelVisitors(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, visitors };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('visitors')
  @HttpCode(201)
  async addVisitor(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = HostelVisitorCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid visitor' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const visitor = await this.connections.withTenantClient(record, (c) =>
        createHostelVisitor(c, principal.accountId, {
          hostelId: parsed.data.hostelId,
          visitorName: parsed.data.visitorName,
          ...(parsed.data.studentId ? { studentId: parsed.data.studentId } : {}),
          ...(parsed.data.purpose ? { purpose: parsed.data.purpose } : {}),
        }),
      );
      return { tenantId: principal.tenantId, visitor };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('visitors/:id/checkout')
  @HttpCode(200)
  async checkout(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const visitor = await this.connections.withTenantClient(record, (c) =>
        checkoutHostelVisitor(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, visitor };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('leave-outs')
  async leaveOuts(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const leaveOuts = await this.connections.withTenantClient(record, (c) =>
        listHostelLeaveOuts(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, leaveOuts };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('leave-outs')
  @HttpCode(201)
  async addLeaveOut(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = HostelLeaveOutCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid leave-out' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const leaveOut = await this.connections.withTenantClient(record, (c) =>
        createHostelLeaveOut(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, leaveOut };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('leave-outs/:id')
  async patchLeave(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = HostelLeaveOutPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid leave-out status' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const leaveOut = await this.connections.withTenantClient(record, (c) =>
        patchHostelLeaveOut(c, principal.accountId, id, parsed.data.status),
      );
      return { tenantId: principal.tenantId, leaveOut };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('students/:studentId')
  async studentView(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const view = await this.connections.withTenantClient(record, (c) =>
        studentHostelView(c, principal.accountId, studentId),
      );
      return { tenantId: principal.tenantId, ...view };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get()
  async list(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      await assertTenantPlanModule(this.controlPool, principal.tenantId, 'hostels');
      const hostels = await this.connections.withTenantClient(record, (c) =>
        listHostels(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, hostels };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post()
  @HttpCode(201)
  async create(@Req() req: Request, @Body() body: unknown, @Headers('x-forwarded-host') host?: string) {
    const parsed = HostelCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid hostel' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const hostel = await this.connections.withTenantClient(record, (c) =>
        createHostel(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, hostel };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':id')
  async one(@Req() req: Request, @Param('id') id: string, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const hostel = await this.connections.withTenantClient(record, (c) =>
        getHostel(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, hostel };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch(':id')
  async patch(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = HostelPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid hostel' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const hostel = await this.connections.withTenantClient(record, (c) =>
        patchHostel(c, principal.accountId, id, {
          ...(parsed.data.name ? { name: parsed.data.name } : {}),
          ...(parsed.data.genderFor ? { genderFor: parsed.data.genderFor } : {}),
          ...(parsed.data.amountKobo !== undefined ? { amountKobo: parsed.data.amountKobo } : {}),
          ...(parsed.data.customFields ? { customFields: parsed.data.customFields } : {}),
        }),
      );
      return { tenantId: principal.tenantId, hostel };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Delete(':id')
  async remove(@Req() req: Request, @Param('id') id: string, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        deleteHostel(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':id/rooms')
  @HttpCode(201)
  async room(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = HostelRoomCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid room' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const hostel = await this.connections.withTenantClient(record, (c) =>
        addHostelRoom(c, principal.accountId, id, parsed.data),
      );
      return { tenantId: principal.tenantId, hostel };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':id/boarders')
  @HttpCode(201)
  async boarder(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = HostelBoarderAssignSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid boarder' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const assigned = await this.connections.withTenantClient(record, (c) =>
        assignBoarder(c, principal.accountId, id, parsed.data),
      );
      return { tenantId: principal.tenantId, assigned };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
