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
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  TEACHING_SCHEME_TXT_MAX_BYTES,
  archiveTeachingScheme,
  createTeachingSchemeFile,
  createTeachingSchemePaste,
  downloadTeachingSchemeFile,
  getTeachingScheme,
  getTeachingSchemeOptions,
  listTeachingSchemes,
  resolveDocMaxBytes,
  reviewTeachingScheme,
  submitTeachingScheme,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { RequireSchoolSessionGuard } from './school-auth.guard.js';
import {
  applyPrivateDownloadHeaders,
  assertUploadRateAllowed,
  rejectRangeRequests,
} from './transfer-security.js';

@Controller('teaching-schemes')
@UseGuards(RequireSchoolSessionGuard)
export class TeachingSchemesController {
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
        getTeachingSchemeOptions(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...options };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get()
  async list(
    @Req() req: Request,
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        listTeachingSchemes(c, principal.accountId, {
          ...(q ? { q } : {}),
          ...(status ? { status } : {}),
        }),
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
      const scheme = await this.connections.withTenantClient(record, (c) =>
        getTeachingScheme(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, scheme };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('paste')
  @HttpCode(201)
  async createPaste(
    @Req() req: Request,
    @Body()
    body: {
      title?: string;
      classGroupId?: string;
      subjectId?: string;
      academicYearId?: string | null;
      bodyText?: string;
      submit?: boolean;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const scheme = await this.connections.withTenantClient(record, (c) =>
        createTeachingSchemePaste(c, principal.accountId, {
          title: String(body.title ?? ''),
          classGroupId: String(body.classGroupId ?? ''),
          subjectId: String(body.subjectId ?? ''),
          academicYearId: body.academicYearId ? String(body.academicYearId) : null,
          bodyText: String(body.bodyText ?? ''),
          submit: Boolean(body.submit),
        }),
      );
      return { tenantId: principal.tenantId, scheme };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('file')
  @HttpCode(201)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: Math.max(resolveDocMaxBytes(), TEACHING_SCHEME_TXT_MAX_BYTES),
        files: 1,
        fields: 12,
        parts: 16,
        headerPairs: 40,
      },
    }),
  )
  async createFile(
    @Req() req: Request,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body()
    body: {
      title?: string;
      classGroupId?: string;
      subjectId?: string;
      academicYearId?: string | null;
      submit?: string | boolean;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      assertUploadRateAllowed(principal.tenantId, principal.accountId);
      if (!file?.buffer?.length) {
        throw new TenantAccessError('FILE_EMPTY', 'Choose a PDF or plain text file');
      }
      const submit =
        body.submit === true || body.submit === 'true' || body.submit === '1';
      const scheme = await this.connections.withTenantClient(record, (c) =>
        createTeachingSchemeFile(c, principal.accountId, principal.tenantId, {
          title: String(body.title ?? ''),
          classGroupId: String(body.classGroupId ?? ''),
          subjectId: String(body.subjectId ?? ''),
          academicYearId: body.academicYearId ? String(body.academicYearId) : null,
          originalFilename: file.originalname,
          declaredMime: file.mimetype,
          bytes: file.buffer,
          submit,
        }),
      );
      return { tenantId: principal.tenantId, scheme };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':id/submit')
  async submit(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const scheme = await this.connections.withTenantClient(record, (c) =>
        submitTeachingScheme(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, scheme };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch(':id/review')
  async review(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: { decision?: string; reviewNote?: string | null },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const decision = String(body.decision ?? '');
      if (decision !== 'approved' && decision !== 'returned') {
        throw new TenantAccessError('SCHEME_DECISION', 'decision must be approved or returned');
      }
      const scheme = await this.connections.withTenantClient(record, (c) =>
        reviewTeachingScheme(c, principal.accountId, id, {
          decision,
          reviewNote: body.reviewNote ?? null,
        }),
      );
      return { tenantId: principal.tenantId, scheme };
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
        archiveTeachingScheme(c, principal.accountId, id),
      );
      return;
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':id/file')
  async download(
    @Req() req: Request,
    @Res() res: Response,
    @Param('id') id: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      rejectRangeRequests(req);
      const file = await this.connections.withTenantClient(record, (c) =>
        downloadTeachingSchemeFile(c, principal.accountId, id),
      );
      applyPrivateDownloadHeaders(res, {
        filename: file.filename,
        contentType: file.mime,
      });
      res.status(200).send(file.bytes);
    } catch (err) {
      this.mapErr(err);
    }
  }
}
