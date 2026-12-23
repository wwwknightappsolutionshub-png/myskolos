import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Pool } from 'pg';
import type { AppEnv } from '@myskolos/contracts';
import {
  ChatMessageCreateSchema,
  PlatformBroadcastSchema,
  PlatformChatCreateSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  createPlatformBroadcast,
  createPlatformChatThread,
  getPlatformMessagingInboxSummary,
  listPlatformBroadcasts,
  listPlatformChatMessages,
  listPlatformChatThreads,
  postPlatformChatMessage,
} from '@myskolos/db';
import { CONTROL_POOL, ENV, TENANT_CONNECTIONS } from './tenant.module.js';
import { resolvePlatformSessionForRequest } from './platform-session-resolve.js';

@Controller('platform/messaging')
export class PlatformMessagingController {
  constructor(
    @Inject(ENV) private readonly env: AppEnv,
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
  ) {}

  private rejectLegacyHeader(req: Request): void {
    if (req.headers['x-platform-session']) {
      throw new ForbiddenException({ code: 'PLATFORM_HEADER_AUTH_DISABLED' });
    }
  }

  private async requireFullPlatformSession(req: Request): Promise<{ accountId: string }> {
    this.rejectLegacyHeader(req);
    const token = req.cookies?.[this.env.PLATFORM_SESSION_COOKIE_NAME] as string | undefined;
    if (!token) throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    const session = await resolvePlatformSessionForRequest(this.controlPool, token, this.env);
    if (!session || session.authLevel !== 'full') {
      throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    }
    return { accountId: session.accountId };
  }

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get('summary')
  async summary(@Req() req: Request) {
    await this.requireFullPlatformSession(req);
    const inbox = await getPlatformMessagingInboxSummary(this.controlPool);
    return {
      unread: inbox.unread,
      notices: inbox.notices,
      channel: 'in_app',
    };
  }

  @Get('broadcasts')
  async listBroadcasts(@Req() req: Request) {
    await this.requireFullPlatformSession(req);
    const broadcasts = await listPlatformBroadcasts(this.controlPool);
    return { broadcasts, channel: 'in_app' };
  }

  @Post('broadcasts')
  @HttpCode(201)
  async createBroadcast(@Req() req: Request, @Body() body: unknown) {
    const principal = await this.requireFullPlatformSession(req);
    const parsed = PlatformBroadcastSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid broadcast' });
    }
    try {
      const result = await createPlatformBroadcast(this.controlPool, this.connections, {
        platformAccountId: principal.accountId,
        title: parsed.data.title,
        body: parsed.data.body,
        audience: parsed.data.audience,
        tenantIds: parsed.data.tenantIds,
      });
      return {
        ...result,
        channel: 'in_app',
        note: 'In-app inbox only — device push / SMS deferred (COM-02 / OD-09).',
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('threads')
  async listThreads(@Req() req: Request, @Query('tenantId') tenantId?: string) {
    await this.requireFullPlatformSession(req);
    const threads = await listPlatformChatThreads(this.controlPool, {
      tenantId: tenantId || undefined,
    });
    return { threads };
  }

  @Post('threads')
  @HttpCode(201)
  async createThread(@Req() req: Request, @Body() body: unknown) {
    const principal = await this.requireFullPlatformSession(req);
    const parsed = PlatformChatCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid chat' });
    }
    try {
      const result = await createPlatformChatThread(this.controlPool, this.connections, {
        platformAccountId: principal.accountId,
        tenantId: parsed.data.tenantId,
        subject: parsed.data.subject,
        firstMessage: parsed.data.firstMessage,
      });
      return result;
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('threads/:threadId')
  async getThread(@Req() req: Request, @Param('threadId') threadId: string) {
    await this.requireFullPlatformSession(req);
    try {
      const messages = await listPlatformChatMessages(this.controlPool, threadId, {
        markPlatformRead: true,
      });
      return { threadId, messages };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('threads/:threadId/messages')
  @HttpCode(201)
  async postMessage(
    @Req() req: Request,
    @Param('threadId') threadId: string,
    @Body() body: unknown,
  ) {
    const principal = await this.requireFullPlatformSession(req);
    const parsed = ChatMessageCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid message' });
    }
    try {
      const message = await postPlatformChatMessage(this.controlPool, this.connections, {
        threadId,
        senderRealm: 'platform',
        senderAccountId: principal.accountId,
        body: parsed.data.body,
      });
      return { message };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
