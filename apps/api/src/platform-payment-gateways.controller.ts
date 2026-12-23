import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AppEnv } from '@myskolos/contracts';
import type { Pool } from 'pg';
import {
  PlatformPaymentGatewaySetDefaultSchema,
  PlatformPaymentGatewayUpsertSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  listPlatformPaymentGateways,
  setDefaultPlatformPaymentGateway,
  upsertPlatformPaymentGateway,
  getPlatformPaymentGatewayInternal,
  recordGatewayTestOutcome,
  testBachsGatewayConnection,
  testFlutterwaveGatewayConnection,
  testStripeGatewayConnection,
  testNombaGatewayConnection,
} from '@myskolos/db';
import { CONTROL_POOL, ENV } from './tenant.module.js';
import { resolvePlatformSessionForRequest } from './platform-session-resolve.js';

@Controller('platform/payment-gateways')
export class PlatformPaymentGatewaysController {
  constructor(
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
    @Inject(ENV) private readonly env: AppEnv,
  ) {}

  private rejectLegacyHeader(req: Request): void {
    if (req.headers['x-platform-session']) {
      throw new ForbiddenException({ code: 'PLATFORM_HEADER_AUTH_DISABLED' });
    }
  }

  private async requirePlatformSession(req: Request): Promise<{ accountId: string }> {
    this.rejectLegacyHeader(req);
    const token = req.cookies?.ms_platform_session;
    if (!token) throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    const session = await resolvePlatformSessionForRequest(this.controlPool, token, this.env);
    if (!session) throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    return { accountId: session.accountId };
  }

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      throw new BadRequestException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get()
  async list(@Req() req: Request) {
    await this.requirePlatformSession(req);
    const gateways = await listPlatformPaymentGateways(this.controlPool);
    return { gateways };
  }

  @Post()
  @HttpCode(200)
  async upsert(@Req() req: Request, @Body() body: unknown) {
    const principal = await this.requirePlatformSession(req);
    const parsed = PlatformPaymentGatewayUpsertSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Invalid gateway payload' });
    }
    try {
      const gateway = await upsertPlatformPaymentGateway(this.controlPool, {
        actorId: principal.accountId,
        provider: parsed.data.provider,
        mode: parsed.data.mode,
        status: parsed.data.status,
        publicKey: parsed.data.publicKey,
        apiSecret: parsed.data.apiSecret,
        webhookSecret: parsed.data.webhookSecret,
      });
      return { gateway };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('set-default')
  @HttpCode(200)
  async setDefault(@Req() req: Request, @Body() body: unknown) {
    const principal = await this.requirePlatformSession(req);
    const parsed = PlatformPaymentGatewaySetDefaultSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Invalid set-default payload' });
    }
    try {
      const gateways = await setDefaultPlatformPaymentGateway(this.controlPool, {
        actorId: principal.accountId,
        gatewayId: parsed.data.gatewayId,
      });
      return { gateways };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('test-connection')
  @HttpCode(200)
  async testConnection(@Req() req: Request, @Body() body: unknown) {
    await this.requirePlatformSession(req);
    const parsed = PlatformPaymentGatewaySetDefaultSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'gatewayId required' });
    }
    try {
      const gw = await getPlatformPaymentGatewayInternal(this.controlPool, parsed.data.gatewayId);
      if (!gw) throw new TenantAccessError('GATEWAY_NOT_FOUND', 'Gateway row not found');
      let result: { ok: boolean; detail: string };
      if (gw.provider === 'bachs') {
        result = await testBachsGatewayConnection(gw);
      } else if (gw.provider === 'flutterwave') {
        result = await testFlutterwaveGatewayConnection(gw);
      } else if (gw.provider === 'stripe') {
        result = await testStripeGatewayConnection(gw);
      } else if (gw.provider === 'nomba') {
        result = await testNombaGatewayConnection(gw);
      } else {
        result = {
          ok: Boolean(gw.apiSecret),
          detail: gw.apiSecret
            ? 'Credentials stored — checkout not implemented for this provider in Phase A'
            : 'API secret not configured',
        };
      }
      await recordGatewayTestOutcome(
        this.controlPool,
        gw.id,
        result.ok ? 'ok' : 'failed',
        result.detail,
      );
      return { ok: result.ok, detail: result.detail };
    } catch (err) {
      this.mapErr(err);
    }
  }
}