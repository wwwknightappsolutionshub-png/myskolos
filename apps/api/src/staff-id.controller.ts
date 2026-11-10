import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  accountHasRole,
  clockStaffIdAttendance,
  getStaffIdPrintContext,
  issueStaffIdCards,
  listStaffIdRoster,
  resolveStaffIdScan,
  setStaffIdPhoto,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { resolveRequestHost } from './host.js';

@Controller('staff-id')
export class StaffIdController {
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

  private async tenantByHost(req: Request, forwardedHost?: string) {
    const host = resolveRequestHost(req, forwardedHost);
    const record = await this.registry.resolveActiveByHost(host);
    return { record, host };
  }

  private async requireAdmin(client: Parameters<typeof accountHasRole>[0], accountId: string) {
    const ok = await accountHasRole(client, accountId, 'school_admin');
    if (!ok) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  }

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      if (
        err.code === 'CARD_NOT_FOUND' ||
        err.code === 'CARD_TOKEN_INVALID' ||
        err.code === 'CARD_EXPIRED'
      ) {
        throw new NotFoundException({ code: err.code, message: err.message });
      }
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get()
  async list(
    @Req() req: Request,
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('q') q: string | undefined,
    @Query('limit') limit: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        const [roster, printContext] = await Promise.all([
          listStaffIdRoster(c, {
            academicYearId: String(academicYearId ?? ''),
            ...(q ? { q } : {}),
            ...(limit ? { limit: Number(limit) } : {}),
          }),
          getStaffIdPrintContext(c),
        ]);
        return { ...roster, printContext };
      });
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('issue')
  @HttpCode(200)
  async issue(
    @Req() req: Request,
    @Body() body: { academicYearId?: string; staffIds?: string[] },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return issueStaffIdCards(c, principal.accountId, {
          academicYearId: String(body.academicYearId ?? ''),
          staffIds: Array.isArray(body.staffIds) ? body.staffIds.map(String) : [],
        });
      });
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('photo')
  @HttpCode(200)
  async photo(
    @Req() req: Request,
    @Body() body: { staffId?: string; documentId?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return setStaffIdPhoto(
          c,
          principal.accountId,
          String(body.staffId ?? ''),
          String(body.documentId ?? ''),
        );
      });
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('scan/:token')
  async scan(
    @Req() req: Request,
    @Param('token') token: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    try {
      const { record } = await this.tenantByHost(req, forwardedHost);
      const viewer = await this.sessions.optionalPrincipal(req, forwardedHost);
      if (viewer && viewer.tenantId !== record.id) {
        throw new ForbiddenException({ code: 'TENANT_MISMATCH' });
      }
      const card = await this.connections.withTenantClient(record, (c) =>
        resolveStaffIdScan(c, token, viewer?.accountId ?? null),
      );
      return { tenantId: record.id, card };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('scan/:token/attendance')
  @HttpCode(200)
  async clock(
    @Req() req: Request,
    @Param('token') token: string,
    @Body() body: { action?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        clockStaffIdAttendance(c, principal.accountId, token, String(body.action ?? '')),
      );
      return { tenantId: principal.tenantId, ...result, ok: true };
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      this.mapErr(err);
    }
  }
}
