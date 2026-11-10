import {
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Param,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  TenantResolutionError,
  downloadPublishedWebsiteCover,
  getPublicWebsite,
  getPublicWebsitePage,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { resolveRequestHost } from './host.js';
import { rejectRangeRequests } from './transfer-security.js';

@Controller('public/website')
export class PublicWebsiteController {
  constructor(
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
  ) {}

  private async tenantFromHost(req: Request, forwardedHost?: string) {
    const host = resolveRequestHost(req, forwardedHost);
    const record = await this.registry.resolveActiveByHost(host);
    return record;
  }

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    if (err instanceof TenantResolutionError) {
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get()
  async site(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    try {
      const record = await this.tenantFromHost(req, forwardedHost);
      const website = await this.connections.withTenantClient(record, (c) => getPublicWebsite(c));
      return { tenantId: record.id, ...website };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('pages/:slug')
  async page(
    @Req() req: Request,
    @Param('slug') slug: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    try {
      const record = await this.tenantFromHost(req, forwardedHost);
      const website = await this.connections.withTenantClient(record, (c) =>
        getPublicWebsitePage(c, slug),
      );
      return { tenantId: record.id, ...website };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('pages/:slug/cover')
  async cover(
    @Req() req: Request,
    @Res() res: Response,
    @Param('slug') slug: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    try {
      const record = await this.tenantFromHost(req, forwardedHost);
      const file = await this.connections.withTenantClient(record, (c) =>
        downloadPublishedWebsiteCover(c, slug),
      );
      res.setHeader('Content-Type', file.contentType);
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-SHA256', file.checksumSha256);
      res.status(200).send(file.bytes);
    } catch (err) {
      this.mapErr(err);
    }
  }
}
