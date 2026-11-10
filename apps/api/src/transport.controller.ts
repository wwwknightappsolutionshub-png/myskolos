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
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';
import type { Pool } from 'pg';
import {
  SecurityOperativeCreateSchema,
  TransportDriverBioPatchSchema,
  TransportDriverCreateSchema,
  TransportFatalityCreateSchema,
  TransportFeeSetupSchema,
  TransportIncidentCreateSchema,
  TransportClockSchema,
  TransportRouteCreateSchema,
  TransportRoutePatchSchema,
  TransportScanSchema,
  TransportSosSchema,
  TransportStopsReplaceSchema,
  TransportStudentAssignSchema,
  TransportVehicleCreateSchema,
  TransportDriverAssignRouteSchema,
  TransportDriverAssignVehicleSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  assignDriverToRoute,
  assignDriverVehicle,
  addFatalityOption,
  addSecurityOperative,
  assignStudentToRoute,
  clockDriver,
  createDriver,
  createTransportIncident,
  createInAppNotification,
  createRoute,
  createVehicle,
  deleteRoute,
  deleteSecurityOperative,
  exportTodayList,
  getDriver,
  getRoute,
  getTransportFeeSettings,
  listAdminRecipients,
  listDriverAccounts,
  listDrivers,
  listTransportIncidents,
  listRouteStudents,
  listRouteOccupancy,
  listRoutes,
  listSecurityOperatives,
  listTransportPupils,
  listVehicles,
  mapsDestinationForDriver,
  patchOwnDriverBio,
  patchRoute,
  recordSosEvent,
  recordTransportScan,
  replaceRouteStops,
  sosReadiness,
  todayList,
  transportContext,
  uploadVehicleDoc,
  upsertTransportFeeSettings,
  getSchoolChannelActivation,
} from '@myskolos/db';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { RequireSchoolSessionGuard } from './school-auth.guard.js';
import { dispatchTransactionalEmail, schoolAppBase } from './email-dispatch.js';
import { dispatchWhatsAppOutbox } from './whatsapp-dispatch.js';
import { dispatchLiveSms } from './channel-dispatch.js';
import { applyPrivateDownloadHeaders, rejectRangeRequests } from './transfer-security.js';
import { createLogger } from '@myskolos/observability';

const log = createLogger('transport');

function localToday(): string {
  const d = new Date();
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

@Controller('transport')
@UseGuards(RequireSchoolSessionGuard)
export class TransportController {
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
    log.error({ err, pgCode }, 'transport_request_failed');
    if (pgCode === '42P01') {
      throw new InternalServerErrorException({
        code: 'TRANSPORT_SCHEMA_MISSING',
        message: 'Transport is not installed on this school database. Apply school migrations, then retry.',
      });
    }
    throw new InternalServerErrorException({
      code: 'TRANSPORT_UNAVAILABLE',
      message: 'Unable to complete this transport request',
    });
  }

  @Get('context')
  async context(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const ctx = await this.connections.withTenantClient(record, (c) =>
        transportContext(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...ctx };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('sos/status')
  async sosStatus(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const status = await this.connections.withTenantClient(record, (c) =>
        sosReadiness(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...status };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('operatives')
  async operatives(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const operatives = await this.connections.withTenantClient(record, (c) =>
        listSecurityOperatives(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, operatives };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('operatives')
  @HttpCode(201)
  async addOperative(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = SecurityOperativeCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid operative' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const operative = await this.connections.withTenantClient(record, (c) =>
        addSecurityOperative(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, operative };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Delete('operatives/:id')
  async removeOperative(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      await this.connections.withTenantClient(record, (c) =>
        deleteSecurityOperative(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, deleted: true };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('driver-accounts')
  async driverAccounts(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const accounts = await this.connections.withTenantClient(record, (c) =>
        listDriverAccounts(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, accounts };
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
        listTransportPupils(c, principal.accountId, academicYearId),
      );
      return { tenantId: principal.tenantId, pupils };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('vehicles')
  async vehicles(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const vehicles = await this.connections.withTenantClient(record, (c) =>
        listVehicles(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, vehicles };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('vehicles')
  @HttpCode(201)
  async addVehicle(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = TransportVehicleCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid vehicle' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const vehicle = await this.connections.withTenantClient(record, (c) =>
        createVehicle(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, vehicle };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('vehicles/:id/docs')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } }))
  async vehicleDoc(
    @Req() req: Request,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Headers('x-forwarded-host') host?: string,
  ) {
    if (!file?.buffer) {
      throw new ForbiddenException({ code: 'FILE_REQUIRED', message: 'File is required' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const doc = await this.connections.withTenantClient(record, (c) =>
        uploadVehicleDoc(c, principal.accountId, principal.tenantId, id, {
          buffer: file.buffer,
          originalName: file.originalname,
        }),
      );
      return { tenantId: principal.tenantId, document: doc };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('drivers')
  async drivers(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const drivers = await this.connections.withTenantClient(record, (c) =>
        listDrivers(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, drivers };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('drivers')
  @HttpCode(201)
  async addDriver(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = TransportDriverCreateSchema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const message = issue?.message ?? 'Invalid driver';
      const field = issue?.path[0] ? String(issue.path[0]) : '';
      throw new ForbiddenException(
        field
          ? { code: 'VALIDATION_ERROR', message, field }
          : { code: 'VALIDATION_ERROR', message },
      );
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const created = await this.connections.withTenantClient(record, (c) =>
        createDriver(c, principal.accountId, parsed.data),
      );
      if (created.passwordSetup) {
        const schoolHost = host?.trim() || record.primaryHost;
        const url = `${schoolAppBase(schoolHost)}${created.passwordSetup.acceptPath}`;
        const text = [
          `Hello ${created.driver.fullName},`,
          '',
          'You have been added as a school driver (non-academic staff) on MySkolOS.',
          'Create your password with this link (valid 7 days). Do not share it:',
          url,
        ].join('\n');
        await dispatchTransactionalEmail(this.controlPool, {
          to: created.passwordSetup.email,
          subject: 'Create your MySkolOS driver password',
          text,
          purpose: 'transport_driver_invite',
        });
        await dispatchWhatsAppOutbox({
          toPhone: created.passwordSetup.whatsappNumber,
          text,
          purpose: 'transport_driver_invite',
          tenantId: principal.tenantId,
          controlPool: this.controlPool,
          schoolEnabled: (
            await this.connections.withTenantClient(record, (c) => getSchoolChannelActivation(c))
          ).whatsapp,
        });
      }
      return {
        tenantId: principal.tenantId,
        driver: created.driver,
        passwordSetup: created.passwordSetup
          ? { email: created.passwordSetup.email, whatsappNumber: created.passwordSetup.whatsappNumber }
          : null,
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('drivers/me/clock')
  @HttpCode(201)
  async clockMe(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = TransportClockSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid clock' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const driver = await this.connections.withTenantClient(record, (c) =>
        clockDriver(c, principal.accountId, parsed.data.kind),
      );
      return { tenantId: principal.tenantId, driver };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('drivers/:id/assign-vehicle')
  @HttpCode(200)
  async assignVehicle(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = TransportDriverAssignVehicleSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Vehicle is required' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const route = await this.connections.withTenantClient(record, (c) =>
        assignDriverVehicle(c, principal.accountId, id, parsed.data.vehicleId),
      );
      const driver = await this.connections.withTenantClient(record, (c) =>
        getDriver(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, driver, route };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('drivers/:id/assign-route')
  @HttpCode(201)
  async assignRoute(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = TransportDriverAssignRouteSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Route is required' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const route = await this.connections.withTenantClient(record, (c) =>
        assignDriverToRoute(c, principal.accountId, id, parsed.data.routeId),
      );
      const driver = await this.connections.withTenantClient(record, (c) =>
        getDriver(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, driver, route };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('drivers/:id')
  async driver(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const driver = await this.connections.withTenantClient(record, (c) =>
        getDriver(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, driver };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('drivers/me')
  async patchMe(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = TransportDriverBioPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid driver bio' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const driver = await this.connections.withTenantClient(record, (c) =>
        patchOwnDriverBio(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, driver };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('routes')
  async routes(
    @Req() req: Request,
    @Query('academicTermId') academicTermId?: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const routes = await this.connections.withTenantClient(record, (c) =>
        listRoutes(c, principal.accountId, academicTermId),
      );
      return { tenantId: principal.tenantId, routes };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('routes')
  @HttpCode(201)
  async addRoute(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = TransportRouteCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid route' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const route = await this.connections.withTenantClient(record, (c) =>
        createRoute(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, route };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('routes/:id')
  async editRoute(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = TransportRoutePatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid route' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const route = await this.connections.withTenantClient(record, (c) =>
        patchRoute(c, principal.accountId, id, parsed.data),
      );
      return { tenantId: principal.tenantId, route };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('routes/:id')
  async route(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const route = await this.connections.withTenantClient(record, (c) =>
        getRoute(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, route };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('routes/:id/stops')
  async stops(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = TransportStopsReplaceSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid stops' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const route = await this.connections.withTenantClient(record, (c) =>
        replaceRouteStops(c, principal.accountId, id, parsed.data.stops),
      );
      return { tenantId: principal.tenantId, route };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Delete('routes/:id')
  async removeRoute(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        deleteRoute(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('routes/:id/students')
  async students(
    @Req() req: Request,
    @Param('id') id: string,
    @Query('academicYearId') academicYearId?: string,
    @Query('academicTermId') academicTermId?: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const students = await this.connections.withTenantClient(record, (c) =>
        listRouteStudents(c, principal.accountId, {
          routeId: id,
          academicYearId,
          academicTermId,
        }),
      );
      return { tenantId: principal.tenantId, students };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('routes/:id/students')
  @HttpCode(201)
  async assign(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = TransportStudentAssignSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid assignment' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const assignment = await this.connections.withTenantClient(record, (c) =>
        assignStudentToRoute(c, principal.accountId, { routeId: id, ...parsed.data }),
      );
      return { tenantId: principal.tenantId, assignment };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('fee')
  async fee(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const fee = await this.connections.withTenantClient(record, (c) =>
        getTransportFeeSettings(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, fee };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('fee')
  async saveFee(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = TransportFeeSetupSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid fee' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const fee = await this.connections.withTenantClient(record, (c) =>
        upsertTransportFeeSettings(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, fee };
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
      const routes = await this.connections.withTenantClient(record, (c) =>
        listRouteOccupancy(c, principal.accountId, academicTermId),
      );
      return { tenantId: principal.tenantId, routes };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('today')
  async today(
    @Req() req: Request,
    @Query('date') date?: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const list = await this.connections.withTenantClient(record, (c) =>
        todayList(c, principal.accountId, date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : localToday()),
      );
      return { tenantId: principal.tenantId, ...list };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('today/export')
  async todayExport(
    @Req() req: Request,
    @Res() res: Response,
    @Query('date') date?: string,
    @Query('format') format?: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    rejectRangeRequests(req);
    const fmt = format === 'excel' || format === 'pdf' ? format : 'csv';
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const file = await this.connections.withTenantClient(record, (c) =>
        exportTodayList(
          c,
          principal.accountId,
          date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : localToday(),
          fmt,
        ),
      );
      applyPrivateDownloadHeaders(res, { filename: file.filename, contentType: file.contentType });
      res.status(200).send(file.body);
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('scans')
  @HttpCode(201)
  async scan(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = TransportScanSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid scan' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        recordTransportScan(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, scan: result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('incidents')
  async incidents(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const incidents = await this.connections.withTenantClient(record, (c) =>
        listTransportIncidents(c, principal.accountId),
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
    const parsed = TransportIncidentCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid incident' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const incident = await this.connections.withTenantClient(record, (c) =>
        createTransportIncident(c, principal.accountId, parsed.data),
      );
      const admins = await this.connections.withTenantClient(record, (c) => listAdminRecipients(c));
      for (const admin of admins) {
        await dispatchTransactionalEmail(this.controlPool, {
          to: admin.email,
          subject: 'Transport incident reported',
          text: `${parsed.data.title}\n${parsed.data.location}\n${parsed.data.incidentDate} ${parsed.data.incidentTime}`,
          purpose: 'transport_incident',
        });
        if (admin.phoneE164) {
          await dispatchWhatsAppOutbox({
            toPhone: admin.phoneE164,
            text: `MySkolOS incident: ${parsed.data.title} at ${parsed.data.location}`,
            purpose: 'transport_incident',
            tenantId: principal.tenantId,
            controlPool: this.controlPool,
            schoolEnabled: (
              await this.connections.withTenantClient(record, (c) => getSchoolChannelActivation(c))
            ).whatsapp,
          });
        }
      }
      return { tenantId: principal.tenantId, incident };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('fatality-options')
  @HttpCode(201)
  async fatality(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = TransportFatalityCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid fatality option' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const option = await this.connections.withTenantClient(record, (c) =>
        addFatalityOption(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, option };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('maps')
  async maps(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const maps = await this.connections.withTenantClient(record, (c) =>
        mapsDestinationForDriver(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...maps };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('sos')
  async sos(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = TransportSosSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid SOS' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const ready = await this.connections.withTenantClient(record, (c) =>
        sosReadiness(c, principal.accountId),
      );
      const loc =
        parsed.data.latitude && parsed.data.longitude
          ? `Location ${parsed.data.latitude},${parsed.data.longitude}`
          : 'Location unavailable';
      const text = `MySkolOS SOS from ${principal.displayName ?? 'staff'}. ${loc}`;
      let smsStatus = 'SMS not provisioned';
      const smsTargets = [
        ...ready.adminPhones,
        ...(await this.connections.withTenantClient(record, async (c) => {
          const ops = await c.query(`SELECT phone_e164 FROM security_operatives`);
          return ops.rows.map((r) => String(r.phone_e164));
        })),
      ];
      const channels = await this.connections.withTenantClient(record, (c) =>
        getSchoolChannelActivation(c),
      );
      if (!ready.adminPhoneConfigured) {
        smsStatus = 'blocked_no_admin_phone';
      } else {
        const results: string[] = [];
        for (const phone of smsTargets) {
          const sent = await dispatchLiveSms(
            this.controlPool,
            principal.tenantId,
            phone,
            text,
            'transport_sos',
            channels.sms,
          );
          results.push(
            sent.status === 'sent' || sent.status === 'outbox'
              ? sent.status
              : sent.status === 'skipped'
                ? sent.reason
                : sent.message,
          );
        }
        smsStatus = results.includes('sent')
          ? 'sent'
          : results.includes('outbox')
            ? 'outbox'
            : results.find((r) => r === 'SMS not provisioned') ?? results[0] ?? 'SMS not provisioned';
      }
      await this.connections.withTenantClient(record, async (c) => {
        await recordSosEvent(c, principal.accountId, {
          latitude: parsed.data.latitude,
          longitude: parsed.data.longitude,
          smsStatus,
        });
        const admins = await listAdminRecipients(c);
        for (const admin of admins) {
          await createInAppNotification(c, {
            accountId: admin.id,
            kind: 'transport',
            title: 'Transport SOS',
            body: text,
            href: '/app/facilities/transport',
            sourceType: 'transport_sos',
          });
          await dispatchTransactionalEmail(this.controlPool, {
            to: admin.email,
            subject: 'Transport SOS',
            text,
            purpose: 'transport_sos',
          });
          if (admin.phoneE164) {
            await dispatchWhatsAppOutbox({
              toPhone: admin.phoneE164,
              text,
              purpose: 'transport_sos',
              tenantId: principal.tenantId,
              controlPool: this.controlPool,
              schoolEnabled: channels.whatsapp,
            });
          }
        }
      });
      return {
        tenantId: principal.tenantId,
        smsStatus,
        smsMessage:
          smsStatus === 'sent' || smsStatus === 'outbox' ? smsStatus : 'SMS not provisioned',
      };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
