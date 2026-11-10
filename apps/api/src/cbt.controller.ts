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
  Put,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  closeCbtExam,
  createCbtExam,
  getCbtAttempt,
  getCbtExam,
  listCbtExams,
  listCbtPaperOptions,
  publishCbtExam,
  saveCbtAnswers,
  startCbtAttempt,
  submitCbtAttempt,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';

@Controller('cbt')
export class CbtController {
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

  @Get('exams/options')
  async options(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const papers = await this.connections.withTenantClient(record, (c) =>
        listCbtPaperOptions(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, papers };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('exams')
  async list(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const exams = await this.connections.withTenantClient(record, (c) =>
        listCbtExams(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, exams };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('exams/:examId')
  async getOne(
    @Req() req: Request,
    @Param('examId') examId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        getCbtExam(c, principal.accountId, examId),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('exams')
  @HttpCode(201)
  async create(
    @Req() req: Request,
    @Body()
    body: {
      examPaperId?: string;
      startsAt?: string;
      endsAt?: string;
      durationMinutes?: number;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const exam = await this.connections.withTenantClient(record, (c) =>
        createCbtExam(c, principal.accountId, {
          examPaperId: String(body.examPaperId ?? ''),
          startsAt: String(body.startsAt ?? ''),
          endsAt: String(body.endsAt ?? ''),
          ...(body.durationMinutes != null ? { durationMinutes: Number(body.durationMinutes) } : {}),
        }),
      );
      return { tenantId: principal.tenantId, exam };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('exams/:examId/publish')
  @HttpCode(200)
  async publish(
    @Req() req: Request,
    @Param('examId') examId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const exam = await this.connections.withTenantClient(record, (c) =>
        publishCbtExam(c, principal.accountId, examId),
      );
      return { tenantId: principal.tenantId, exam };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('exams/:examId/close')
  @HttpCode(200)
  async close(
    @Req() req: Request,
    @Param('examId') examId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const exam = await this.connections.withTenantClient(record, (c) =>
        closeCbtExam(c, principal.accountId, examId),
      );
      return { tenantId: principal.tenantId, exam };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('exams/:examId/start')
  @HttpCode(200)
  async start(
    @Req() req: Request,
    @Param('examId') examId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const attempt = await this.connections.withTenantClient(record, (c) =>
        startCbtAttempt(c, principal.accountId, examId),
      );
      return { tenantId: principal.tenantId, attempt };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('attempts/:attemptId')
  async getAttempt(
    @Req() req: Request,
    @Param('attemptId') attemptId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const attempt = await this.connections.withTenantClient(record, (c) =>
        getCbtAttempt(c, principal.accountId, attemptId),
      );
      return { tenantId: principal.tenantId, attempt };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('attempts/:attemptId/answers')
  async save(
    @Req() req: Request,
    @Param('attemptId') attemptId: string,
    @Body() body: { answers?: Array<{ questionId?: string; selectedOption?: string }> },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const attempt = await this.connections.withTenantClient(record, (c) =>
        saveCbtAnswers(
          c,
          principal.accountId,
          attemptId,
          (body.answers ?? []).map((a) => ({
            questionId: String(a.questionId ?? ''),
            selectedOption: String(a.selectedOption ?? ''),
          })),
        ),
      );
      return { tenantId: principal.tenantId, attempt };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('attempts/:attemptId/submit')
  @HttpCode(200)
  async submit(
    @Req() req: Request,
    @Param('attemptId') attemptId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const attempt = await this.connections.withTenantClient(record, (c) =>
        submitCbtAttempt(c, principal.accountId, attemptId),
      );
      return { tenantId: principal.tenantId, attempt };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
