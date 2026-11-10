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
import {
  ChatMessageCreateSchema,
  ChatThreadCreateSchema,
  QuietHoursPatchSchema,
  SchoolBroadcastSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  accountHasRole,
  broadcastSchoolNotification,
  createChatThread,
  getChatThread,
  listChatMessages,
  listChatThreads,
  listMessagingDirectory,
  listInAppNotifications,
  listPlatformChatMessages,
  listPlatformChatThreads,
  markAllNotificationsRead,
  markNotificationRead,
  postChatMessage,
  postPlatformChatMessage,
  unreadNotificationCount,
  deferredNotificationCount,
  getEffectiveQuietHours,
  isInQuietHours,
  updateOwnQuietHours,
  QUIET_HOURS_POLICY,
} from '@myskolos/db';
import { releaseQuietHoursForTenant } from './quiet-hours-sweep.js';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';

@Controller()
export class MessagingController {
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

  @Get('messaging/directory')
  async directory(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const destinations = await this.connections.withTenantClient(record, (c) =>
        listMessagingDirectory(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, destinations };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('messaging/threads')
  async listThreads(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const threads = await this.connections.withTenantClient(record, (c) =>
        listChatThreads(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, threads };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('messaging/threads')
  @HttpCode(201)
  async createThread(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = ChatThreadCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid chat thread' });
    }
    if (parsed.data.destination !== 'office' && !parsed.data.peerAccountId) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Choose who to write to' });
    }
    try {
      const thread = await this.connections.withTenantClient(record, (c) =>
        createChatThread(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, thread };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('messaging/threads/:threadId')
  async getThread(
    @Req() req: Request,
    @Param('threadId') threadId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const thread = await this.connections.withTenantClient(record, (c) =>
        getChatThread(c, principal.accountId, threadId),
      );
      const messages = await this.connections.withTenantClient(record, (c) =>
        listChatMessages(c, principal.accountId, threadId),
      );
      return { tenantId: principal.tenantId, thread, messages };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('messaging/threads/:threadId/messages')
  @HttpCode(201)
  async postMessage(
    @Req() req: Request,
    @Param('threadId') threadId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = ChatMessageCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid message' });
    }
    try {
      const message = await this.connections.withTenantClient(record, (c) =>
        postChatMessage(c, principal.accountId, threadId, parsed.data.body),
      );
      return { tenantId: principal.tenantId, message };
    } catch (err) {
      this.mapErr(err);
    }
  }

  /** Platform↔school-admin threads for this tenant (control-plane backed). */
  @Get('messaging/platform-threads')
  async listPlatformThreads(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal } = await this.tenantFor(req, forwardedHost);
    if (!principal.roles.includes('school_admin')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'School admin only' });
    }
    try {
      const threads = await listPlatformChatThreads(this.controlPool, {
        tenantId: principal.tenantId,
      });
      return { tenantId: principal.tenantId, threads };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('messaging/platform-threads/:threadId')
  async getPlatformThread(
    @Req() req: Request,
    @Param('threadId') threadId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal } = await this.tenantFor(req, forwardedHost);
    if (!principal.roles.includes('school_admin')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'School admin only' });
    }
    try {
      const messages = await listPlatformChatMessages(this.controlPool, threadId, {
        tenantId: principal.tenantId,
      });
      return { tenantId: principal.tenantId, threadId, messages };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('messaging/platform-threads/:threadId/messages')
  @HttpCode(201)
  async replyPlatformThread(
    @Req() req: Request,
    @Param('threadId') threadId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal } = await this.tenantFor(req, forwardedHost);
    if (!principal.roles.includes('school_admin')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'School admin only' });
    }
    const parsed = ChatMessageCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid message' });
    }
    try {
      const message = await postPlatformChatMessage(this.controlPool, this.connections, {
        threadId,
        senderRealm: 'school',
        senderAccountId: principal.accountId,
        body: parsed.data.body,
        tenantId: principal.tenantId,
      });
      return { tenantId: principal.tenantId, message };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('notifications/quiet-hours')
  async getQuietHours(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      return await this.connections.withTenantClient(record, async (c) => {
        const pref = await getEffectiveQuietHours(c, principal.accountId);
        const deferredCount = await deferredNotificationCount(c, principal.accountId);
        const now = new Date();
        const quietNow = pref.enabled && isInQuietHours(now, pref.startsAt, pref.endsAt, pref.timeZone);
        return {
          tenantId: principal.tenantId,
          policyId: QUIET_HOURS_POLICY,
          source: pref.source,
          enabled: pref.enabled,
          startsAt: pref.startsAt,
          endsAt: pref.endsAt,
          timeZone: pref.timeZone,
          schoolPolicy: {
            enabled: pref.schoolPolicy.enabled,
            startsAt: pref.schoolPolicy.startsAt,
            endsAt: pref.schoolPolicy.endsAt,
            timeZone: pref.schoolPolicy.timeZone,
          },
          inQuietHoursNow: quietNow,
          deferredCount,
        };
      });
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('notifications/quiet-hours')
  async patchQuietHours(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = QuietHoursPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid quiet hours' });
    }
    try {
      const pref = await this.connections.withTenantClient(record, (c) =>
        updateOwnQuietHours(c, principal.accountId, parsed.data),
      );
      return {
        tenantId: principal.tenantId,
        policyId: QUIET_HOURS_POLICY,
        source: pref.source,
        enabled: pref.enabled,
        startsAt: pref.startsAt,
        endsAt: pref.endsAt,
        timeZone: pref.timeZone,
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('notifications/quiet-hours/release')
  @HttpCode(200)
  async releaseQuietHours(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const admin = await this.connections.withTenantClient(record, (c) =>
        accountHasRole(c, principal.accountId, 'school_admin'),
      );
      if (!admin) {
        throw new ForbiddenException({ code: 'QUIET_HOURS_ADMIN_REQUIRED' });
      }
      const result = await releaseQuietHoursForTenant({
        tenant: record,
        connections: this.connections,
        controlPool: this.controlPool,
      });
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('notifications')
  async listNotifications(
    @Req() req: Request,
    @Query('unreadOnly') unreadOnly?: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const notifications = await this.connections.withTenantClient(record, (c) =>
        listInAppNotifications(c, principal.accountId, {
          unreadOnly: unreadOnly === '1' || unreadOnly === 'true',
        }),
      );
      const unread = await this.connections.withTenantClient(record, (c) =>
        unreadNotificationCount(c, principal.accountId),
      );
      const unreadMessages = await this.connections.withTenantClient(record, (c) =>
        unreadNotificationCount(c, principal.accountId, { kind: 'chat_message' }),
      );
      return {
        tenantId: principal.tenantId,
        notifications,
        unread,
        unreadMessages,
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('notifications/broadcast')
  @HttpCode(201)
  async broadcast(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = SchoolBroadcastSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid broadcast' });
    }
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        broadcastSchoolNotification(c, principal.accountId, parsed.data),
      );
      return {
        tenantId: principal.tenantId,
        recipientCount: result.recipientCount,
        channel: 'in_app',
        note: 'In-app inbox is source of truth. Lock-screen Web Push uses a generic title only when a device is registered (OD-09 lab outbox).',
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('notifications/:notificationId/read')
  async markRead(
    @Req() req: Request,
    @Param('notificationId') notificationId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const notification = await this.connections.withTenantClient(record, (c) =>
        markNotificationRead(c, principal.accountId, notificationId),
      );
      return { tenantId: principal.tenantId, notification };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('notifications/read-all')
  @HttpCode(200)
  async markAllRead(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const updated = await this.connections.withTenantClient(record, (c) =>
        markAllNotificationsRead(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, updated };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
