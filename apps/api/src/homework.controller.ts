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
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Request, Response } from 'express';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  attachHomeworkFile,
  createHomeworkTask,
  downloadHomeworkFile,
  getHomeworkTask,
  listHomeworkClassOptions,
  listHomeworkTasks,
  patchHomeworkTask,
  publishHomeworkTask,
  resolveDocMaxBytes,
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
      priority?: string;
      studentIds?: string[];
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
          ...(body.priority ? { priority: body.priority } : {}),
          ...(body.studentIds ? { studentIds: body.studentIds } : {}),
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
    @Body() body: { title?: string; body?: string; dueOn?: string; priority?: string; studentIds?: string[] },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const task = await this.connections.withTenantClient(record, (c) =>
        patchHomeworkTask(c, principal.accountId, taskId, {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.body !== undefined ? { body: body.body } : {}),
          ...(body.dueOn !== undefined ? { dueOn: body.dueOn } : {}),
          ...(body.priority !== undefined ? { priority: body.priority } : {}),
          ...(body.studentIds !== undefined ? { studentIds: body.studentIds } : {}),
        }),
      );
      return { tenantId: principal.tenantId, task };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':taskId/attachment')
  @HttpCode(201)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: resolveDocMaxBytes(), files: 1 },
    }),
  )
  async attach(
    @Req() req: Request,
    @Param('taskId') taskId: string,
    @UploadedFile() file: { originalname?: string; mimetype?: string; buffer?: Buffer } | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    if (!file?.buffer?.length) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'File is required' });
    }
    try {
      const declaredMime = file.mimetype;
      const bytes = file.buffer as Buffer;
      const task = await this.connections.withTenantClient(record, (c) =>
        attachHomeworkFile(c, principal.accountId, principal.tenantId, taskId, {
          originalFilename: String(file.originalname ?? 'upload.pdf'),
          ...(declaredMime ? { declaredMime } : {}),
          bytes,
        }),
      );
      return { tenantId: principal.tenantId, task };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':taskId/files/:documentId')
  async download(
    @Req() req: Request,
    @Res() res: Response,
    @Param('taskId') taskId: string,
    @Param('documentId') documentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const file = await this.connections.withTenantClient(record, (c) =>
        downloadHomeworkFile(c, principal.accountId, taskId, documentId),
      );
      const filename = file.filename.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 180) || 'homework';
      res.setHeader('Content-Type', file.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(file.bytes);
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
