import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Pool } from 'pg';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  accountHasRole,
  createCampus,
  createClassArm,
  deleteClassArm,
  ensureDefaultClassesAndArms,
  getSetupChecklist,
  isSetupComplete,
  listCampuses,
  listClassArms,
  setDefaultCampus,
  updateCampus,
  updateClassArm,
  type ArmStatus,
  type CampusStatus,
} from '@myskolos/db';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { maybeNotifySuccessfulOnboarded } from './setup-complete-notify.js';

@Controller('school')
export class CampusesController {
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

  private async requireAdmin(client: Parameters<typeof accountHasRole>[0], accountId: string) {
    const ok = await accountHasRole(client, accountId, 'school_admin');
    if (!ok) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  }

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      if (err.code.endsWith('_NOT_FOUND')) {
        throw new NotFoundException({ code: err.code, message: err.message });
      }
      if (err.code.endsWith('_IN_USE') || err.code.endsWith('_DUPLICATE')) {
        throw new ConflictException({ code: err.code, message: err.message });
      }
      if (err.code.endsWith('_INVALID') || err.code.endsWith('_INACTIVE') || err.code.endsWith('_MISMATCH')) {
        throw new BadRequestException({ code: err.code, message: err.message });
      }
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get('campuses')
  async list(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const campuses = await this.connections.withTenantClient(record, (c) => listCampuses(c));
    return { tenantId: principal.tenantId, campuses };
  }

  @Post('campuses')
  @HttpCode(201)
  async create(
    @Req() req: Request,
    @Body()
    body: {
      code?: string;
      name?: string;
      addressLine1?: string | null;
      city?: string | null;
      stateRegion?: string | null;
      countryCode?: string;
      isDefault?: boolean;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const campus = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        const wasCompleteBefore = isSetupComplete(await getSetupChecklist(c));
        const next = await createCampus(c, principal.accountId, {
          code: String(body.code ?? ''),
          name: String(body.name ?? ''),
          ...(body.addressLine1 !== undefined ? { addressLine1: body.addressLine1 } : {}),
          ...(body.city !== undefined ? { city: body.city } : {}),
          ...(body.stateRegion !== undefined ? { stateRegion: body.stateRegion } : {}),
          ...(body.countryCode !== undefined ? { countryCode: body.countryCode } : {}),
          ...(body.isDefault !== undefined ? { isDefault: body.isDefault } : {}),
        });
        await maybeNotifySuccessfulOnboarded({
          controlPool: this.controlPool,
          tenant: record,
          client: c,
          wasCompleteBefore,
        });
        return next;
      });
      return { tenantId: principal.tenantId, campus };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('campuses/:campusId')
  @HttpCode(200)
  async patch(
    @Req() req: Request,
    @Param('campusId') campusId: string,
    @Body()
    body: {
      code?: string;
      name?: string;
      addressLine1?: string | null;
      city?: string | null;
      stateRegion?: string | null;
      countryCode?: string;
      status?: CampusStatus;
      isDefault?: boolean;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const campus = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return updateCampus(c, campusId, body);
      });
      return { tenantId: principal.tenantId, campus };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('campuses/:campusId/default')
  @HttpCode(200)
  async makeDefault(
    @Req() req: Request,
    @Param('campusId') campusId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const campus = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return setDefaultCampus(c, campusId);
      });
      return { tenantId: principal.tenantId, campus };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('class-arms')
  async listArms(
    @Req() req: Request,
    @Query('classGroupId') classGroupId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const arms = await this.connections.withTenantClient(record, async (c) => {
      await ensureDefaultClassesAndArms(c, principal.accountId);
      return listClassArms(c, classGroupId ? { classGroupId } : undefined);
    });
    return { tenantId: principal.tenantId, arms };
  }

  @Post('class-arms')
  @HttpCode(201)
  async createArm(
    @Req() req: Request,
    @Body()
    body: {
      classGroupId?: string;
      code?: string;
      name?: string;
      room?: string | null;
      capacity?: number | null;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const arm = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return createClassArm(c, principal.accountId, {
          classGroupId: String(body.classGroupId ?? ''),
          code: String(body.code ?? ''),
          name: String(body.name ?? ''),
          ...(body.room !== undefined ? { room: body.room } : {}),
          ...(body.capacity !== undefined ? { capacity: body.capacity } : {}),
        });
      });
      return { tenantId: principal.tenantId, arm };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('class-arms/:armId')
  @HttpCode(200)
  async patchArm(
    @Req() req: Request,
    @Param('armId') armId: string,
    @Body()
    body: {
      code?: string;
      name?: string;
      room?: string | null;
      capacity?: number | null;
      status?: ArmStatus;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const arm = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return updateClassArm(c, armId, body);
      });
      return { tenantId: principal.tenantId, arm };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Delete('class-arms/:armId')
  @HttpCode(200)
  async removeArm(
    @Req() req: Request,
    @Param('armId') armId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        await deleteClassArm(c, armId);
      });
      return { tenantId: principal.tenantId, deleted: true };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
