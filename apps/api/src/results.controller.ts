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
} from '@nestjs/common';
import type { Response } from 'express';
import type { Request } from 'express';
import {
  ResultCommentSchema,
  ResultDraftCreateSchema,
  ResultSupersedeSchema,
  TranscriptIssueSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  accountHasRole,
  finalizeResultSnapshot,
  generateResultDrafts,
  getResultSnapshot,
  getStudentTranscript,
  issueStudentTranscript,
  listResultHistory,
  previewOfferingTermResults,
  publishResultSnapshot,
  setResultComment,
  studentTranscriptPdf,
  supersedeResultSnapshot,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { applyPrivateDownloadHeaders, rejectRangeRequests } from './transfer-security.js';

@Controller('results')
export class ResultsController {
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

  private async requireActor(client: Parameters<typeof accountHasRole>[0], accountId: string) {
    const admin = await accountHasRole(client, accountId, 'school_admin');
    const teacher = await accountHasRole(client, accountId, 'teacher');
    if (!admin && !teacher) {
      throw new TenantAccessError(
        'RESULT_SCOPE_REQUIRED',
        'Results require school_admin or an active subject teaching assignment',
      );
    }
  }

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get()
  async preview(
    @Req() req: Request,
    @Query('offeringId') offeringId: string | undefined,
    @Query('academicTermId') academicTermId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    if (!offeringId || !academicTermId) {
      throw new ForbiddenException({
        code: 'VALIDATION_ERROR',
        message: 'offeringId and academicTermId are required',
      });
    }
    try {
      const preview = await this.connections.withTenantClient(record, async (c) => {
        await this.requireActor(c, principal.accountId);
        return previewOfferingTermResults(c, principal.accountId, offeringId, academicTermId);
      });
      return { tenantId: principal.tenantId, ...preview };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('transcripts')
  @HttpCode(201)
  async issueTranscript(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = TranscriptIssueSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid transcript request' });
    }
    try {
      const transcript = await this.connections.withTenantClient(record, (c) =>
        issueStudentTranscript(c, principal.accountId, {
          studentId: parsed.data.studentId,
          academicYearId: parsed.data.academicYearId,
          ...(parsed.data.commentText !== undefined
            ? { commentText: parsed.data.commentText }
            : {}),
        }),
      );
      return { tenantId: principal.tenantId, transcript };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('transcripts/:transcriptId/pdf')
  async transcriptPdf(
    @Req() req: Request,
    @Res() res: Response,
    @Param('transcriptId') transcriptId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const pdf = await this.connections.withTenantClient(record, (c) =>
        studentTranscriptPdf(c, principal.accountId, transcriptId),
      );
      applyPrivateDownloadHeaders(res, {
        contentType: 'application/pdf',
        filename: pdf.filename,
      });
      res.status(200).send(pdf.bytes);
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('transcripts/:transcriptId')
  async getTranscript(
    @Req() req: Request,
    @Param('transcriptId') transcriptId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const transcript = await this.connections.withTenantClient(record, (c) =>
        getStudentTranscript(c, principal.accountId, transcriptId),
      );
      return { tenantId: principal.tenantId, transcript };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('drafts')
  @HttpCode(201)
  async drafts(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = ResultDraftCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid result draft' });
    }
    try {
      const snapshots = await this.connections.withTenantClient(record, async (c) => {
        return generateResultDrafts(c, principal.accountId, parsed.data);
      });
      return { tenantId: principal.tenantId, snapshots };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch(':snapshotId/comment')
  async comment(
    @Req() req: Request,
    @Param('snapshotId') snapshotId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = ResultCommentSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid comment' });
    }
    try {
      const snapshot = await this.connections.withTenantClient(record, (c) =>
        setResultComment(c, principal.accountId, snapshotId, parsed.data.commentText),
      );
      return { tenantId: principal.tenantId, snapshot };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':snapshotId/history')
  async history(
    @Req() req: Request,
    @Param('snapshotId') snapshotId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const snapshots = await this.connections.withTenantClient(record, async (c) => {
        return listResultHistory(c, principal.accountId, snapshotId);
      });
      return { tenantId: principal.tenantId, snapshots };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':snapshotId')
  async getOne(
    @Req() req: Request,
    @Param('snapshotId') snapshotId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const snapshot = await this.connections.withTenantClient(record, async (c) => {
        return getResultSnapshot(c, principal.accountId, snapshotId);
      });
      return { tenantId: principal.tenantId, snapshot };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':snapshotId/finalize')
  @HttpCode(200)
  async finalize(
    @Req() req: Request,
    @Param('snapshotId') snapshotId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const snapshot = await this.connections.withTenantClient(record, async (c) => {
        return finalizeResultSnapshot(c, principal.accountId, snapshotId);
      });
      return { tenantId: principal.tenantId, snapshot };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':snapshotId/publish')
  @HttpCode(200)
  async publish(
    @Req() req: Request,
    @Param('snapshotId') snapshotId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const snapshot = await this.connections.withTenantClient(record, async (c) => {
        return publishResultSnapshot(c, principal.accountId, snapshotId);
      });
      return { tenantId: principal.tenantId, snapshot };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':snapshotId/supersede')
  @HttpCode(200)
  async supersede(
    @Req() req: Request,
    @Param('snapshotId') snapshotId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = ResultSupersedeSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({
        code: 'VALIDATION_ERROR',
        message: 'Invalid supersede payload',
      });
    }
    try {
      const snapshot = await this.connections.withTenantClient(record, async (c) => {
        return supersedeResultSnapshot(c, principal.accountId, snapshotId, parsed.data.reason);
      });
      return { tenantId: principal.tenantId, snapshot };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
