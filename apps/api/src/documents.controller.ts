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
import { DocumentUploadMetaSchema } from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  archiveSchoolDocument,
  downloadSchoolDocument,
  getSchoolDocument,
  listDocumentTemplates,
  listSchoolDocuments,
  resolveDocMaxBytes,
  saveDocumentTemplate,
  uploadSchoolDocument,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { RequireSchoolSessionGuard } from './school-auth.guard.js';
import {
  applyPrivateDownloadHeaders,
  assertUploadRateAllowed,
  rejectRangeRequests,
} from './transfer-security.js';

@Controller('documents')
@UseGuards(RequireSchoolSessionGuard)
export class DocumentsController {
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
    @Query('q') q?: string,
    @Query('lifecycle') lifecycle?: string,
    @Query('ownerType') ownerType?: string,
    @Query('ownerId') ownerId?: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const documents = await this.connections.withTenantClient(record, (c) =>
        listSchoolDocuments(c, principal.accountId, { q, lifecycle, ownerType, ownerId }),
      );
      return { tenantId: principal.tenantId, documents };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post()
  @HttpCode(201)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: resolveDocMaxBytes(),
        files: 1,
        fields: 8,
        parts: 12,
        headerPairs: 40,
      },
    }),
  )
  async upload(
    @Req() req: Request,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    // Guard already validated session before multer buffered the body.
    // Revalidate immediately before durable accept so a revoke mid-upload cannot finalize.
    const initial = await this.tenantFor(req, forwardedHost);
    assertUploadRateAllowed(initial.principal.tenantId, initial.principal.accountId);
    if (!file?.buffer?.length) {
      throw new ForbiddenException({ code: 'FILE_REQUIRED', message: 'file is required' });
    }
    const meta = DocumentUploadMetaSchema.safeParse({
      title: req.body?.title,
      category: req.body?.category || 'general',
      ownerType: req.body?.ownerType || 'school',
      ownerId: req.body?.ownerId || null,
    });
    if (!meta.success) {
      throw new ForbiddenException({ code: 'DOC_INVALID', message: 'Invalid document metadata' });
    }
    try {
      const fresh = await this.tenantFor(req, forwardedHost);
      if (fresh.principal.sessionId !== initial.principal.sessionId) {
        throw new ForbiddenException({ code: 'SESSION_CHANGED' });
      }
      const document = await this.connections.withTenantClient(fresh.record, (c) =>
        uploadSchoolDocument(c, fresh.principal.accountId, fresh.principal.tenantId, {
          title: meta.data.title,
          category: meta.data.category,
          ownerType: meta.data.ownerType,
          ownerId: meta.data.ownerId ?? null,
          originalFilename: file.originalname || 'upload.bin',
          declaredMime: file.mimetype,
          bytes: file.buffer,
          ...(String(req.body?.purpose ?? '') === 'enrolment_photo'
            ? { maxBytes: 2 * 1024 * 1024, imageOnly: true }
            : {}),
        }),
      );
      return { tenantId: fresh.principal.tenantId, document };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('templates')
  async listTemplates(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const templates = await this.connections.withTenantClient(record, (c) =>
        listDocumentTemplates(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, templates };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('templates')
  @HttpCode(201)
  async createTemplate(
    @Req() req: Request,
    @Body()
    body: {
      kind?: string;
      name?: string;
      headerText?: string;
      bodyText?: string;
      footerText?: string;
      isActive?: boolean;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const template = await this.connections.withTenantClient(record, (c) =>
        saveDocumentTemplate(c, principal.accountId, {
          kind: String(body.kind ?? ''),
          name: String(body.name ?? ''),
          ...(body.headerText !== undefined ? { headerText: body.headerText } : {}),
          ...(body.bodyText !== undefined ? { bodyText: body.bodyText } : {}),
          ...(body.footerText !== undefined ? { footerText: body.footerText } : {}),
          ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        }),
      );
      return { tenantId: principal.tenantId, template };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('templates/:templateId')
  async updateTemplate(
    @Req() req: Request,
    @Param('templateId') templateId: string,
    @Body()
    body: {
      kind?: string;
      name?: string;
      headerText?: string;
      bodyText?: string;
      footerText?: string;
      isActive?: boolean;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const template = await this.connections.withTenantClient(record, (c) =>
        saveDocumentTemplate(c, principal.accountId, {
          id: templateId,
          kind: String(body.kind ?? ''),
          name: String(body.name ?? ''),
          ...(body.headerText !== undefined ? { headerText: body.headerText } : {}),
          ...(body.bodyText !== undefined ? { bodyText: body.bodyText } : {}),
          ...(body.footerText !== undefined ? { footerText: body.footerText } : {}),
          ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        }),
      );
      return { tenantId: principal.tenantId, template };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':documentId')
  async getOne(
    @Req() req: Request,
    @Param('documentId') documentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const document = await this.connections.withTenantClient(record, (c) =>
        getSchoolDocument(c, principal.accountId, documentId),
      );
      return { tenantId: principal.tenantId, document };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':documentId/archive')
  @HttpCode(200)
  async archive(
    @Req() req: Request,
    @Param('documentId') documentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const document = await this.connections.withTenantClient(record, (c) =>
        archiveSchoolDocument(c, principal.accountId, documentId),
      );
      return { tenantId: principal.tenantId, document };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':documentId/download')
  async download(
    @Req() req: Request,
    @Res() res: Response,
    @Param('documentId') documentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        downloadSchoolDocument(c, principal.accountId, documentId),
      );
      // Revalidate immediately before any bytes leave the process.
      await this.tenantFor(req, forwardedHost);
      applyPrivateDownloadHeaders(res, {
        contentType: result.contentType,
        filename: result.filename,
      });
      res.setHeader('X-Content-SHA256', result.checksumSha256);
      res.status(200).send(result.bytes);
    } catch (err) {
      this.mapErr(err);
    }
  }
}
