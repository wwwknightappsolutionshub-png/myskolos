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
  addQuestionToExamPaper,
  archiveExamPaper,
  createExamPaper,
  finalizeExamPaper,
  getExamPaper,
  getExamPaperOptions,
  listExamPapers,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { RequireSchoolSessionGuard } from './school-auth.guard.js';

@Controller('exam-papers')
@UseGuards(RequireSchoolSessionGuard)
export class ExamPapersController {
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
        getExamPaperOptions(c, principal.accountId),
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
        listExamPapers(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':id')
  async getOne(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const paper = await this.connections.withTenantClient(record, (c) =>
        getExamPaper(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, paper };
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
      academicYearId?: string | null;
      title?: string;
      timeAllowedMinutes?: number;
      versionCount?: number;
      gradebookColumnKey?: string | null;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const paper = await this.connections.withTenantClient(record, (c) =>
        createExamPaper(c, principal.accountId, {
          classGroupId: String(body.classGroupId ?? ''),
          subjectId: String(body.subjectId ?? ''),
          academicYearId: body.academicYearId ? String(body.academicYearId) : null,
          title: String(body.title ?? ''),
          ...(body.timeAllowedMinutes != null
            ? { timeAllowedMinutes: Number(body.timeAllowedMinutes) }
            : {}),
          ...(body.versionCount != null ? { versionCount: Number(body.versionCount) } : {}),
          gradebookColumnKey: body.gradebookColumnKey ?? null,
        }),
      );
      return { tenantId: principal.tenantId, paper };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':id/questions')
  async addQuestion(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: { questionId?: string; marks?: number },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const paper = await this.connections.withTenantClient(record, (c) =>
        addQuestionToExamPaper(c, principal.accountId, id, {
          questionId: String(body.questionId ?? ''),
          ...(body.marks != null ? { marks: Number(body.marks) } : {}),
        }),
      );
      return { tenantId: principal.tenantId, paper };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':id/finalize')
  async finalize(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const paper = await this.connections.withTenantClient(record, (c) =>
        finalizeExamPaper(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, paper };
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
        archiveExamPaper(c, principal.accountId, id),
      );
      return;
    } catch (err) {
      this.mapErr(err);
    }
  }
}
