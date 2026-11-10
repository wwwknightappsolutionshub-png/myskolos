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
import type { Pool } from 'pg';
import { AnnouncementCreateSchema, AnnouncementPatchSchema } from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  archiveAnnouncement,
  broadcastSchoolNotification,
  createAnnouncementDraft,
  getAnnouncement,
  listAnnouncements,
  enqueueChannelOutbox,
  getSchoolChannelActivation,
  listGuardianEmailsForAnnouncement,
  planSchoolChannelDelivery,
  publishAnnouncement,
  updateAnnouncementDraft,
  type AnnouncementStatus,
} from '@myskolos/db';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { dispatchTransactionalEmail } from './email-dispatch.js';
import { createLogger } from '@myskolos/observability';

const log = createLogger('announcements');

@Controller('announcements')
export class AnnouncementsController {
  constructor(
    @Inject(SCHOOL_SESSION) private readonly sessions: SchoolSessionService,
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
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
    @Query('status') status?: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const announcements = await this.connections.withTenantClient(record, (c) =>
        listAnnouncements(c, principal.accountId, {
          q,
          status: status as AnnouncementStatus | undefined,
        }),
      );
      return { tenantId: principal.tenantId, announcements };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post()
  @HttpCode(201)
  async create(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = AnnouncementCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid announcement' });
    }
    try {
      const announcement = await this.connections.withTenantClient(record, (c) =>
        createAnnouncementDraft(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, announcement };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':announcementId')
  async get(
    @Req() req: Request,
    @Param('announcementId') announcementId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const announcement = await this.connections.withTenantClient(record, (c) =>
        getAnnouncement(c, principal.accountId, announcementId),
      );
      return { tenantId: principal.tenantId, announcement };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch(':announcementId')
  async patch(
    @Req() req: Request,
    @Param('announcementId') announcementId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = AnnouncementPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({
        code: 'VALIDATION_ERROR',
        message: 'Invalid announcement patch',
      });
    }
    try {
      const announcement = await this.connections.withTenantClient(record, (c) =>
        updateAnnouncementDraft(c, principal.accountId, announcementId, parsed.data),
      );
      return { tenantId: principal.tenantId, announcement };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':announcementId/publish')
  @HttpCode(201)
  async publish(
    @Req() req: Request,
    @Param('announcementId') announcementId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const announcement = await this.connections.withTenantClient(record, async (c) => {
        const published = await publishAnnouncement(c, principal.accountId, announcementId);
        try {
          await broadcastSchoolNotification(c, principal.accountId, {
            title: published.title,
            body: published.body,
            audience: published.audienceType,
            href: `/app/announcements/${published.id}`,
            sourceType: 'announcement',
            sourceId: published.id,
            urgent: published.urgent,
            ...(published.classGroupId ? { classGroupId: published.classGroupId } : {}),
          });
        } catch (err) {
          log.error({ err: String(err), announcementId: published.id }, 'announcement_notify_failed');
        }
        return published;
      });
      if (announcement.emailFamilies) {
        const plan = await this.connections.withTenantClient(record, (c) =>
          planSchoolChannelDelivery(c, { urgent: announcement.urgent }),
        );
        const emails = await this.connections.withTenantClient(record, (c) =>
          listGuardianEmailsForAnnouncement(c),
        );
        const channels = await this.connections.withTenantClient(record, (c) =>
          getSchoolChannelActivation(c),
        );
        for (const to of emails) {
          if (!channels.email) continue;
          if (plan.deferred) {
            await this.connections.withTenantClient(record, (c) =>
              enqueueChannelOutbox(c, {
                channel: 'email',
                purpose: 'announcement_family',
                address: to,
                subject: announcement.title,
                body: announcement.body,
                sourceType: 'announcement',
                sourceId: announcement.id,
                availableAt: plan.availableAt,
                status: 'deferred',
              }),
            );
            continue;
          }
          const result = await dispatchTransactionalEmail(this.controlPool, {
            to,
            subject: announcement.title,
            text: announcement.body,
            purpose: 'announcement_family',
            tenantId: principal.tenantId,
            schoolEnabled: channels.email,
          });
          if (result.status === 'failed') {
            log.error(
              { code: result.code, announcementId: announcement.id },
              'announcement_email_failed',
            );
          }
        }
      }
      return { tenantId: principal.tenantId, announcement };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':announcementId/archive')
  @HttpCode(201)
  async archive(
    @Req() req: Request,
    @Param('announcementId') announcementId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const announcement = await this.connections.withTenantClient(record, (c) =>
        archiveAnnouncement(c, principal.accountId, announcementId),
      );
      return { tenantId: principal.tenantId, announcement };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
