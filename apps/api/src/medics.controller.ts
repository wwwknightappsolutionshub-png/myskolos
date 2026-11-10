import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  InternalServerErrorException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Request, Response } from 'express';
import type { Pool } from 'pg';
import {
  MedicsDisciplineDecideSchema,
  MedicsHealthUpsertSchema,
  MedicsIncidentCreateSchema,
  MedicsExcuseCreateSchema,
  MedicsSickbayCreateSchema,
  MedicsStockCreateSchema,
  MedicsStockMoveSchema,
  MedicsVaccineCreateSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  addMedicsVaccination,
  createActivityExcuse,
  createBehaviourIncident,
  createClinicStockItem,
  createSickbayVisit,
  decideDiscipline,
  downloadSickbayDocument,
  getHealthProfile,
  listActivityExcuses,
  listAllergyCards,
  listBehaviourQueue,
  listClinicStock,
  listHealthRoster,
  listSickbayDay,
  listVaccinationRegister,
  medicsContext,
  moveClinicStock,
  parentHealthView,
  returnActivityExcuse,
  searchMedicsStaff,
  searchMedicsStudents,
  upsertHealthProfile,
  getSchoolChannelActivation,
} from '@myskolos/db';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { dispatchLiveSms } from './channel-dispatch.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { RequireSchoolSessionGuard } from './school-auth.guard.js';
import { createLogger } from '@myskolos/observability';
import { applyPrivateDownloadHeaders, rejectRangeRequests } from './transfer-security.js';

const log = createLogger('medics');

@Controller('medics')
@UseGuards(RequireSchoolSessionGuard)
export class MedicsController {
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
    log.error({ err, pgCode }, 'medics_request_failed');
    if (pgCode === '42P01' || pgCode === '42703') {
      throw new InternalServerErrorException({
        code: 'MEDICS_SCHEMA_MISSING',
        message: 'Medics is not installed on this school database. Apply school migrations, then retry.',
      });
    }
    throw new InternalServerErrorException({
      code: 'MEDICS_UNAVAILABLE',
      message: 'Unable to complete this medics request',
    });
  }

  @Get('context')
  async context(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const ctx = await this.connections.withTenantClient(record, (c) =>
        medicsContext(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...ctx };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('students')
  async students(
    @Req() req: Request,
    @Query('q') q: string | undefined,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const students = await this.connections.withTenantClient(record, (c) =>
        searchMedicsStudents(c, principal.accountId, q ?? ''),
      );
      return { tenantId: principal.tenantId, students };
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
        searchMedicsStaff(c, principal.accountId, q ?? ''),
      );
      return { tenantId: principal.tenantId, staff };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('health-roster')
  async healthRoster(
    @Req() req: Request,
    @Query('q') q: string | undefined,
    @Query('classGroupId') classGroupId: string | undefined,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const students = await this.connections.withTenantClient(record, (c) =>
        listHealthRoster(c, principal.accountId, {
          ...(q ? { q } : {}),
          ...(classGroupId ? { classGroupId } : {}),
        }),
      );
      return { tenantId: principal.tenantId, students };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('health/:studentId')
  async health(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const bundle = await this.connections.withTenantClient(record, (c) =>
        getHealthProfile(c, principal.accountId, studentId),
      );
      return { tenantId: principal.tenantId, ...bundle };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('health/:studentId')
  @HttpCode(200)
  async saveHealth(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = MedicsHealthUpsertSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid health profile' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const bundle = await this.connections.withTenantClient(record, (c) =>
        upsertHealthProfile(c, principal.accountId, studentId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...bundle };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('health/:studentId/vaccinations')
  @HttpCode(201)
  async vaccine(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = MedicsVaccineCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid vaccination' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const bundle = await this.connections.withTenantClient(record, (c) =>
        addMedicsVaccination(c, principal.accountId, studentId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...bundle };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('behaviour')
  async behaviour(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const queue = await this.connections.withTenantClient(record, (c) =>
        listBehaviourQueue(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...queue };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('behaviour/incidents')
  @HttpCode(201)
  async incident(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = MedicsIncidentCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid incident' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const queue = await this.connections.withTenantClient(record, (c) =>
        createBehaviourIncident(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...queue };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('discipline/:actionId/decide')
  @HttpCode(200)
  async decide(
    @Req() req: Request,
    @Param('actionId') actionId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = MedicsDisciplineDecideSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid decision' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const queue = await this.connections.withTenantClient(record, (c) =>
        decideDiscipline(c, principal.accountId, actionId, parsed.data.decision),
      );
      return { tenantId: principal.tenantId, ...queue };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('sickbay')
  async sickbay(
    @Req() req: Request,
    @Query('date') date: string | undefined,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10);
    try {
      const visits = await this.connections.withTenantClient(record, (c) =>
        listSickbayDay(c, principal.accountId, day),
      );
      return { tenantId: principal.tenantId, date: day, visits };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('sickbay')
  @HttpCode(201)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } }))
  async addSickbay(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const shareRaw = body.shareWithParent;
    const sentRaw = body.sentHome;
    let medicines: string[] | undefined;
    if (typeof body.medicines === 'string' && body.medicines.trim()) {
      try {
        const parsedMeds = JSON.parse(body.medicines) as unknown;
        if (Array.isArray(parsedMeds)) medicines = parsedMeds.map((m) => String(m));
      } catch {
        medicines = undefined;
      }
    }
    const payload: {
      studentId: unknown;
      visitedOn: unknown;
      reason: unknown;
      visitedAt?: unknown;
      actionTaken?: unknown;
      outcome?: unknown;
      shareWithParent?: boolean;
      sentHome?: boolean;
      medicines?: string[];
    } = {
      studentId: body.studentId,
      visitedOn: body.visitedOn,
      reason: body.reason,
      shareWithParent: shareRaw === true || shareRaw === 'true',
      sentHome: sentRaw === true || sentRaw === 'true',
    };
    if (typeof body.visitedAt === 'string' && body.visitedAt.trim()) payload.visitedAt = body.visitedAt;
    if (typeof body.actionTaken === 'string' && body.actionTaken.trim()) payload.actionTaken = body.actionTaken;
    if (typeof body.outcome === 'string' && body.outcome.trim()) payload.outcome = body.outcome;
    if (medicines) payload.medicines = medicines;
    const parsed = MedicsSickbayCreateSchema.safeParse(payload);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid sickbay visit' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const created = await this.connections.withTenantClient(record, (c) =>
        createSickbayVisit(c, principal.accountId, principal.tenantId, {
          studentId: parsed.data.studentId,
          visitedOn: parsed.data.visitedOn,
          reason: parsed.data.reason,
          ...(parsed.data.visitedAt ? { visitedAt: parsed.data.visitedAt } : {}),
          ...(parsed.data.actionTaken ? { actionTaken: parsed.data.actionTaken } : {}),
          ...(parsed.data.outcome ? { outcome: parsed.data.outcome } : {}),
          ...(parsed.data.shareWithParent !== undefined
            ? { shareWithParent: parsed.data.shareWithParent }
            : {}),
          ...(parsed.data.sentHome !== undefined ? { sentHome: parsed.data.sentHome } : {}),
          ...(parsed.data.medicines ? { medicines: parsed.data.medicines } : {}),
          ...(file?.buffer
            ? {
                file: {
                  buffer: file.buffer,
                  originalName: file.originalname,
                  ...(file.mimetype ? { declaredMime: file.mimetype } : {}),
                },
              }
            : {}),
        }),
      );
      if (created.sms.phones.length > 0 && created.sms.text) {
        const channels = await this.connections.withTenantClient(record, (c) =>
          getSchoolChannelActivation(c),
        );
        for (const phone of created.sms.phones) {
          await dispatchLiveSms(
            this.controlPool,
            principal.tenantId,
            phone,
            created.sms.text,
            'medics_sent_home',
            channels.sms,
          );
        }
      }
      return { tenantId: principal.tenantId, visits: created.visits };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('sickbay/:visitId/document')
  async sickbayDoc(
    @Req() req: Request,
    @Res() res: Response,
    @Param('visitId') visitId: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    rejectRangeRequests(req);
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const file = await this.connections.withTenantClient(record, (c) =>
        downloadSickbayDocument(c, principal.accountId, visitId),
      );
      applyPrivateDownloadHeaders(res, { filename: file.filename, contentType: file.contentType });
      res.status(200).send(file.body);
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('cards')
  async cards(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const cards = await this.connections.withTenantClient(record, (c) =>
        listAllergyCards(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, cards };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('vaccinations')
  async vaccinations(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const vaccinations = await this.connections.withTenantClient(record, (c) =>
        listVaccinationRegister(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, vaccinations };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('stock')
  async stock(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const items = await this.connections.withTenantClient(record, (c) =>
        listClinicStock(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, items };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('stock')
  @HttpCode(201)
  async addStock(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = MedicsStockCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid cupboard item' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const data = await this.connections.withTenantClient(record, (c) =>
        createClinicStockItem(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...data };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('stock/:itemId/move')
  @HttpCode(200)
  async stockMove(
    @Req() req: Request,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = MedicsStockMoveSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid stock movement' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const data = await this.connections.withTenantClient(record, (c) =>
        moveClinicStock(c, principal.accountId, itemId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...data };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('excuses')
  async excuses(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const excuses = await this.connections.withTenantClient(record, (c) =>
        listActivityExcuses(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, excuses };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('excuses')
  @HttpCode(201)
  async addExcuse(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = MedicsExcuseCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid PE excuse' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const data = await this.connections.withTenantClient(record, (c) =>
        createActivityExcuse(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...data };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('excuses/:excuseId/return')
  @HttpCode(200)
  async returnExcuse(
    @Req() req: Request,
    @Param('excuseId') excuseId: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const data = await this.connections.withTenantClient(record, (c) =>
        returnActivityExcuse(c, principal.accountId, excuseId),
      );
      return { tenantId: principal.tenantId, ...data };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('portal/:studentId')
  async portal(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const view = await this.connections.withTenantClient(record, (c) =>
        parentHealthView(c, principal.accountId, studentId),
      );
      return { tenantId: principal.tenantId, ...view };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
