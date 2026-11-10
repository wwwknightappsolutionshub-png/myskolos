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
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  createQuestionArchiveItem,
  getQuestionArchiveOptions,
  listQuestionArchive,
  setQuestionArchiveStatus,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { RequireSchoolSessionGuard } from './school-auth.guard.js';

@Controller('question-archive')
@UseGuards(RequireSchoolSessionGuard)
export class QuestionArchiveController {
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
        getQuestionArchiveOptions(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...options };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get()
  async list(
    @Req() req: Request,
    @Query('classGroupId') classGroupId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('status') status?: string,
    @Query('q') q?: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        listQuestionArchive(c, principal.accountId, {
          ...(classGroupId ? { classGroupId } : {}),
          ...(subjectId ? { subjectId } : {}),
          ...(status ? { status } : {}),
          ...(q ? { q } : {}),
        }),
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
      stem?: string;
      optionA?: string;
      optionB?: string;
      optionC?: string;
      optionD?: string;
      correctOption?: string;
      difficulty?: string;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const question = await this.connections.withTenantClient(record, (c) =>
        createQuestionArchiveItem(c, principal.accountId, {
          classGroupId: String(body.classGroupId ?? ''),
          subjectId: String(body.subjectId ?? ''),
          topic: String(body.topic ?? ''),
          stem: String(body.stem ?? ''),
          optionA: String(body.optionA ?? ''),
          optionB: String(body.optionB ?? ''),
          optionC: String(body.optionC ?? ''),
          optionD: String(body.optionD ?? ''),
          correctOption: String(body.correctOption ?? ''),
          ...(body.difficulty ? { difficulty: String(body.difficulty) } : {}),
        }),
      );
      return { tenantId: principal.tenantId, question };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch(':id/status')
  async setStatus(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: { status?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const status = String(body.status ?? '');
      if (status !== 'draft' && status !== 'approved' && status !== 'retired') {
        throw new TenantAccessError('QUESTION_STATUS', 'status must be draft, approved, or retired');
      }
      const question = await this.connections.withTenantClient(record, (c) =>
        setQuestionArchiveStatus(c, principal.accountId, id, status),
      );
      return { tenantId: principal.tenantId, question };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
