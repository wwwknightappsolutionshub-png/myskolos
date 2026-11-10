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
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { memoryStorage } from 'multer';
import { WebsitePagePatchSchema, WebsiteSeoPatchSchema } from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  attachWebsiteCover,
  listWebsiteAdmin,
  patchWebsitePage,
  patchWebsiteSeo,
  publishWebsitePage,
  resolveDocMaxBytes,
  unpublishWebsitePage,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { RequireSchoolSessionGuard } from './school-auth.guard.js';
import { assertUploadRateAllowed } from './transfer-security.js';

@Controller('websites')
@UseGuards(RequireSchoolSessionGuard)
export class WebsitesController {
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
  async list(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const website = await this.connections.withTenantClient(record, (c) =>
        listWebsiteAdmin(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...website };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('seo')
  async patchSeo(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = WebsiteSeoPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid SEO settings' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const website = await this.connections.withTenantClient(record, (c) =>
        patchWebsiteSeo(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...website };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('pages/:pageId')
  async patchPage(
    @Req() req: Request,
    @Param('pageId') pageId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = WebsitePagePatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid page' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const website = await this.connections.withTenantClient(record, (c) =>
        patchWebsitePage(c, principal.accountId, pageId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...website };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('pages/:pageId/publish')
  @HttpCode(200)
  async publish(
    @Req() req: Request,
    @Param('pageId') pageId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const website = await this.connections.withTenantClient(record, (c) =>
        publishWebsitePage(c, principal.accountId, pageId),
      );
      return { tenantId: principal.tenantId, ...website };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('pages/:pageId/unpublish')
  @HttpCode(200)
  async unpublish(
    @Req() req: Request,
    @Param('pageId') pageId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const website = await this.connections.withTenantClient(record, (c) =>
        unpublishWebsitePage(c, principal.accountId, pageId),
      );
      return { tenantId: principal.tenantId, ...website };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('pages/:pageId/cover')
  @HttpCode(200)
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
  async cover(
    @Req() req: Request,
    @Param('pageId') pageId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const initial = await this.tenantFor(req, forwardedHost);
    assertUploadRateAllowed(initial.principal.tenantId, initial.principal.accountId);
    if (!file?.buffer?.length) {
      throw new ForbiddenException({ code: 'FILE_REQUIRED', message: 'file is required' });
    }
    try {
      const fresh = await this.tenantFor(req, forwardedHost);
      if (fresh.principal.sessionId !== initial.principal.sessionId) {
        throw new ForbiddenException({ code: 'SESSION_CHANGED' });
      }
      const website = await this.connections.withTenantClient(fresh.record, (c) =>
        attachWebsiteCover(c, fresh.principal.accountId, fresh.principal.tenantId, pageId, {
          originalFilename: file.originalname || 'cover.png',
          declaredMime: file.mimetype,
          bytes: file.buffer,
        }),
      );
      return { tenantId: fresh.principal.tenantId, ...website };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
