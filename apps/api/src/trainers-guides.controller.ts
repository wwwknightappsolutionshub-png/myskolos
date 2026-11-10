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
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  archiveTrainersGuide,
  createTrainersGuide,
  getTrainersGuideOptions,
  listTrainersGuides,
  markTrainersGuideReady,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { RequireSchoolSessionGuard } from './school-auth.guard.js';

@Controller('trainers-guides')
@UseGuards(RequireSchoolSessionGuard)
export class TrainersGuidesController {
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

  @Get('options')
  async options(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const options = await this.connections.withTenantClient(record, (c) =>
        getTrainersGuideOptions(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...options };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get()
  async list(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        listTrainersGuides(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post()
  @HttpCode(201)
  async create(
    @Req() req: Request,
    @Body()
    body: {
      classGroupId?: string;
      subjectId?: string;
      topic?: string;
      objectives?: string | null;
      durationMinutes?: number;
      bodyText?: string;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const guide = await this.connections.withTenantClient(record, (c) =>
        createTrainersGuide(c, principal.accountId, {
          classGroupId: String(body.classGroupId ?? ''),
          subjectId: String(body.subjectId ?? ''),
          topic: String(body.topic ?? ''),
          objectives: body.objectives ?? null,
          ...(body.durationMinutes != null
            ? { durationMinutes: Number(body.durationMinutes) }
            : {}),
          bodyText: String(body.bodyText ?? ''),
        }),
      );
      return { tenantId: principal.tenantId, guide };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':id/ready')
  async ready(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const guide = await this.connections.withTenantClient(record, (c) =>
        markTrainersGuideReady(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, guide };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':id/archive')
  @HttpCode(204)
  async archive(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, (c) =>
        archiveTrainersGuide(c, principal.accountId, id),
      );
      return;
    } catch (err) {
      this.mapErr(err);
    }
  }
}
