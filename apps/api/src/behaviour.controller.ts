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
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  BehaviourAssignSchema,
  BehaviourDecideSchema,
  BehaviourFollowupCreateSchema,
  MedicsIncidentCreateSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  addBehaviourFollowup,
  assignBehaviourIncident,
  completeBehaviourFollowup,
  createBehaviourIncident,
  decideBehaviourIncident,
  getBehaviourIncident,
  listBehaviourIncidents,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';

@Controller('behaviour')
export class BehaviourController {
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

  @Get('incidents')
  async list(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const incidents = await this.connections.withTenantClient(record, (c) =>
        listBehaviourIncidents(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, incidents };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('incidents')
  @HttpCode(201)
  async create(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = MedicsIncidentCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid incident' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, (c) =>
        createBehaviourIncident(c, principal.accountId, parsed.data),
      );
      const incidents = await this.connections.withTenantClient(record, (c) =>
        listBehaviourIncidents(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, incidents };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('incidents/:incidentId')
  async getOne(
    @Req() req: Request,
    @Param('incidentId') incidentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        getBehaviourIncident(c, principal.accountId, incidentId),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('incidents/:incidentId/assign')
  @HttpCode(200)
  async assign(
    @Req() req: Request,
    @Param('incidentId') incidentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = BehaviourAssignSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid assignee' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        assignBehaviourIncident(c, principal.accountId, incidentId, parsed.data.assigneeAccountId),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('incidents/:incidentId/decide')
  @HttpCode(200)
  async decide(
    @Req() req: Request,
    @Param('incidentId') incidentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = BehaviourDecideSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid decision' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        decideBehaviourIncident(c, principal.accountId, incidentId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('incidents/:incidentId/followups')
  @HttpCode(201)
  async followup(
    @Req() req: Request,
    @Param('incidentId') incidentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = BehaviourFollowupCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid follow-up' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        addBehaviourFollowup(c, principal.accountId, incidentId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('followups/:followupId/complete')
  @HttpCode(200)
  async complete(
    @Req() req: Request,
    @Param('followupId') followupId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        completeBehaviourFollowup(c, principal.accountId, followupId),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
