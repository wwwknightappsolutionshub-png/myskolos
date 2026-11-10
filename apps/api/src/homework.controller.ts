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
  createHomeworkTask,
  getHomeworkTask,
  listHomeworkClassOptions,
  listHomeworkTasks,
  patchHomeworkTask,
  publishHomeworkTask,
  unpublishHomeworkTask,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';

@Controller('homework')
export class HomeworkController {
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

  @Get()
  async list(
    @Req() req: Request,
    @Query('classGroupId') classGroupId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const tasks = await this.connections.withTenantClient(record, (c) =>
        listHomeworkTasks(c, principal.accountId, {
          ...(classGroupId ? { classGroupId: String(classGroupId) } : {}),
        }),
      );
      return { tenantId: principal.tenantId, tasks };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('options')
  async options(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const classes = await this.connections.withTenantClient(record, (c) =>
        listHomeworkClassOptions(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, classes };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':taskId')
  async getOne(
    @Req() req: Request,
    @Param('taskId') taskId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const task = await this.connections.withTenantClient(record, (c) =>
        getHomeworkTask(c, principal.accountId, taskId),
      );
      return { tenantId: principal.tenantId, task };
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
      title?: string;
      body?: string;
      dueOn?: string;
      publish?: boolean;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const task = await this.connections.withTenantClient(record, (c) =>
        createHomeworkTask(c, principal.accountId, {
          classGroupId: String(body.classGroupId ?? ''),
          title: String(body.title ?? ''),
          body: body.body,
          dueOn: String(body.dueOn ?? ''),
          publish: body.publish === true,
        }),
      );
      return { tenantId: principal.tenantId, task };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch(':taskId')
  async patch(
    @Req() req: Request,
    @Param('taskId') taskId: string,
    @Body() body: { title?: string; body?: string; dueOn?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const task = await this.connections.withTenantClient(record, (c) =>
        patchHomeworkTask(c, principal.accountId, taskId, body),
      );
      return { tenantId: principal.tenantId, task };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':taskId/publish')
  @HttpCode(200)
  async publish(
    @Req() req: Request,
    @Param('taskId') taskId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const task = await this.connections.withTenantClient(record, (c) =>
        publishHomeworkTask(c, principal.accountId, taskId),
      );
      return { tenantId: principal.tenantId, task };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':taskId/unpublish')
  @HttpCode(200)
  async unpublish(
    @Req() req: Request,
    @Param('taskId') taskId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const task = await this.connections.withTenantClient(record, (c) =>
        unpublishHomeworkTask(c, principal.accountId, taskId),
      );
      return { tenantId: principal.tenantId, task };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
