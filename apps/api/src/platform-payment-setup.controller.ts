import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AppEnv } from '@myskolos/contracts';
import { PaymentSetupActSchema } from '@myskolos/contracts';
import type { Pool } from 'pg';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  TenantResolutionError,
  actOnPlatformPaymentSetupRequest,
  listPlatformPaymentSetupRequests,
  resolveSession,
} from '@myskolos/db';
import { CONTROL_POOL, ENV, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { resolvePlatformSessionForRequest } from './platform-session-resolve.js';
import { resolveRequestHost } from './host.js';

@Controller('platform/cc')
export class PlatformPaymentSetupController {
  constructor(
    @Inject(ENV) private readonly env: AppEnv,
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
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

  private async assertNotSchoolSession(req: Request, forwardedHost?: string): Promise<void> {
    const token = req.cookies?.[this.env.SESSION_COOKIE_NAME] as string | undefined;
    if (!token) return;
    try {
      const host = resolveRequestHost(req, forwardedHost, {
        trustedHostSuffix: this.env.TRUSTED_HOST_SUFFIX,
      });
      const tenant = await this.registry.resolveActiveByHost(host);
      const session = await this.connections.withTenantClient(tenant, (client) =>
        resolveSession(client, token),
      );
      if (session) {
        throw new ForbiddenException({ code: 'SCHOOL_SESSION_FORBIDDEN' });
      }
    } catch (err) {
      if (err instanceof ForbiddenException) throw err;
      if (err instanceof TenantResolutionError) {
        return;
      }
    }
  }

  private async gate(req: Request, forwardedHost?: string) {
    await this.assertNotSchoolSession(req, forwardedHost);
    return this.requireFullPlatformSession(req);
  }

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      if (err.code === 'PAYMENT_SETUP_NOT_FOUND') {
        throw new NotFoundException({ code: err.code, message: err.message });
      }
      if (err.code === 'VALIDATION_ERROR') {
        throw new BadRequestException({ code: err.code, message: err.message });
      }
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get('payment-setup-requests')
  async list(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { requests: await listPlatformPaymentSetupRequests(this.controlPool) };
  }

  @Post('payment-setup-requests/:requestId/act')
  @HttpCode(200)
  async act(
    @Req() req: Request,
    @Param('requestId') requestId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    const parsed = PaymentSetupActSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Invalid action' });
    }
    try {
      const request = await actOnPlatformPaymentSetupRequest(this.controlPool, principal.accountId, requestId, {
        status: parsed.data.status,
        ...(parsed.data.operatorNotes != null ? { operatorNotes: parsed.data.operatorNotes } : {}),
      });
      return { request };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
