import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { PushDeviceRegisterSchema } from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  deletePushDevice,
  getPlatformMessagingSettings,
  listPushDevices,
  listPushOutbox,
  registerPushDevice,
} from '@myskolos/db';
import type { Pool } from 'pg';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';

@Controller('push')
export class PushController {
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
      if (err.code === 'PUSH_DEVICE_NOT_FOUND') {
        throw new NotFoundException({ code: err.code, message: err.message });
      }
      if (
        err.code === 'PUSH_ENDPOINT_INVALID' ||
        err.code === 'PUSH_ENDPOINT_TAKEN' ||
        err.code === 'PUSH_KEYS_INVALID' ||
        err.code === 'PUSH_PAYLOAD_INVALID' ||
        err.code === 'PUSH_PAYLOAD_PII'
      ) {
        throw new BadRequestException({ code: err.code, message: err.message });
      }
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get('vapid-public')
  async vapidPublic(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal } = await this.tenantFor(req, forwardedHost);
    const settings = await getPlatformMessagingSettings(this.controlPool);
    const enabled =
      settings.pushPlatformEnabled &&
      settings.pushAdapter !== 'none' &&
      principal.roles.some((r) => r === 'school_admin' || r === 'teacher' || r === 'parent');
    return {
      tenantId: principal.tenantId,
      enabled,
      publicKey: enabled ? settings.vapidPublicKey : null,
      adapter: settings.pushAdapter,
      note: 'Opt-in only. Denial does not block sign-in. Live Android/iOS delivery is not claimed.',
    };
  }

  @Get('devices')
  async list(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const devices = await this.connections.withTenantClient(record, (c) =>
        listPushDevices(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, devices };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('devices')
  @HttpCode(201)
  async register(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PushDeviceRegisterSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'PUSH_DEVICE_INVALID', issues: parsed.error.issues });
    }
    const settings = await getPlatformMessagingSettings(this.controlPool);
    if (!settings.pushPlatformEnabled || settings.pushAdapter === 'none') {
      throw new BadRequestException({ code: 'PUSH_DISABLED', message: 'Web Push is not provisioned' });
    }
    try {
      const device = await this.connections.withTenantClient(record, (c) =>
        registerPushDevice(c, {
          accountId: principal.accountId,
          sessionId: principal.sessionId,
          endpoint: parsed.data.endpoint,
          p256dh: parsed.data.keys.p256dh,
          auth: parsed.data.keys.auth,
          userAgent: parsed.data.userAgent ?? req.headers['user-agent'] ?? null,
        }),
      );
      return { tenantId: principal.tenantId, device };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Delete('devices/:deviceId')
  @HttpCode(204)
  async remove(
    @Req() req: Request,
    @Param('deviceId') deviceId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, (c) =>
        deletePushDevice(c, principal.accountId, deviceId),
      );
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('outbox')
  async outbox(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const items = await this.connections.withTenantClient(record, (c) =>
        listPushOutbox(c, principal.accountId),
      );
      return {
        tenantId: principal.tenantId,
        items,
        note: 'School lab outbox — generic lock-screen titles only; not live device delivery evidence',
      };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
