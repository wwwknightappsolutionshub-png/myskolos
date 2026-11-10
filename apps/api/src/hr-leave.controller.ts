import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  createLeaveRequest,
  createLeaveType,
  decideLeaveRequest,
  getLeaveRequest,
  listLeaveBalances,
  listLeaveRequests,
  listLeaveTypes,
  patchLeaveType,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';

@Controller('hr/leave')
export class HrLeaveController {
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

  @Get('types')
  async types(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const types = await this.connections.withTenantClient(record, (c) =>
        listLeaveTypes(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, types };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('types')
  @HttpCode(201)
  async createType(
    @Req() req: Request,
    @Body() body: { code?: string; name?: string; entitlementDaysPerYear?: number },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const type = await this.connections.withTenantClient(record, (c) =>
        createLeaveType(c, principal.accountId, {
          code: String(body.code ?? ''),
          name: String(body.name ?? ''),
          entitlementDaysPerYear: Number(body.entitlementDaysPerYear),
        }),
      );
      return { tenantId: principal.tenantId, type };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('types/:typeId')
  async patchType(
    @Req() req: Request,
    @Param('typeId') typeId: string,
    @Body() body: { name?: string; entitlementDaysPerYear?: number; active?: boolean },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const type = await this.connections.withTenantClient(record, (c) =>
        patchLeaveType(c, principal.accountId, typeId, body),
      );
      return { tenantId: principal.tenantId, type };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('balances')
  async balances(
    @Req() req: Request,
    @Query('staffProfileId') staffProfileId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const balances = await this.connections.withTenantClient(record, (c) =>
        listLeaveBalances(c, principal.accountId, staffProfileId),
      );
      return { tenantId: principal.tenantId, balances };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('requests')
  async list(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const requests = await this.connections.withTenantClient(record, (c) =>
        listLeaveRequests(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, requests };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('requests/:requestId')
  async getOne(
    @Req() req: Request,
    @Param('requestId') requestId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        getLeaveRequest(c, principal.accountId, requestId),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('requests')
  @HttpCode(201)
  async create(
    @Req() req: Request,
    @Body()
    body: { leaveTypeId?: string; startsOn?: string; endsOn?: string; reason?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const request = await this.connections.withTenantClient(record, (c) =>
        createLeaveRequest(c, principal.accountId, {
          leaveTypeId: String(body.leaveTypeId ?? ''),
          startsOn: String(body.startsOn ?? ''),
          endsOn: String(body.endsOn ?? ''),
          reason: String(body.reason ?? ''),
        }),
      );
      return { tenantId: principal.tenantId, request };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('requests/:requestId/approve')
  @HttpCode(200)
  async approve(
    @Req() req: Request,
    @Param('requestId') requestId: string,
    @Body() body: { note?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const request = await this.connections.withTenantClient(record, (c) =>
        decideLeaveRequest(c, principal.accountId, requestId, 'approved', body.note),
      );
      return { tenantId: principal.tenantId, request };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('requests/:requestId/reject')
  @HttpCode(200)
  async reject(
    @Req() req: Request,
    @Param('requestId') requestId: string,
    @Body() body: { note?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const request = await this.connections.withTenantClient(record, (c) =>
        decideLeaveRequest(c, principal.accountId, requestId, 'rejected', body.note),
      );
      return { tenantId: principal.tenantId, request };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
