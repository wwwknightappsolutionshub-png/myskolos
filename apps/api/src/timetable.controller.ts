import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  cancelTimetableSubstitution,
  createTimetableSubstitution,
  listTimetableSubstitutions,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';

@Controller('timetable')
export class TimetableController {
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

  @Get('substitutions')
  async list(
    @Req() req: Request,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Query('classGroupId') classGroupId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const substitutions = await this.connections.withTenantClient(record, async (c) =>
        listTimetableSubstitutions(c, principal.accountId, {
          ...(from ? { from: String(from) } : {}),
          ...(to ? { to: String(to) } : {}),
          ...(classGroupId ? { classGroupId: String(classGroupId) } : {}),
        }),
      );
      return { tenantId: principal.tenantId, substitutions };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('substitutions')
  @HttpCode(201)
  async create(
    @Req() req: Request,
    @Body()
    body: {
      slotId?: string;
      onDate?: string;
      coverStaffProfileId?: string;
      coverRoomId?: string | null;
      reason?: string | null;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const substitution = await this.connections.withTenantClient(record, async (c) =>
        createTimetableSubstitution(c, principal.accountId, {
          slotId: String(body.slotId ?? ''),
          onDate: String(body.onDate ?? ''),
          coverStaffProfileId: String(body.coverStaffProfileId ?? ''),
          coverRoomId: body.coverRoomId ?? null,
          reason: body.reason ?? null,
        }),
      );
      return { tenantId: principal.tenantId, substitution };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('substitutions/:substitutionId/cancel')
  @HttpCode(200)
  async cancel(
    @Req() req: Request,
    @Param('substitutionId') substitutionId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const substitution = await this.connections.withTenantClient(record, async (c) =>
        cancelTimetableSubstitution(c, principal.accountId, substitutionId),
      );
      return { tenantId: principal.tenantId, substitution };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
