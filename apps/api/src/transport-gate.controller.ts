import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  InternalServerErrorException,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AppEnv } from '@myskolos/contracts';
import {
  TransportGateClockSchema,
  TransportGateIdentifySchema,
  TransportGateStudentSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  clockGateStaff,
  createParentGateSession,
  gateTodayList,
  identifyGateStaff,
  recordGateStudentAction,
  requireGateSession,
} from '@myskolos/db';
import { ENV, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { resolveRequestHost } from './host.js';
import { createLogger } from '@myskolos/observability';

const log = createLogger('transport-gate');

@Controller('transport/gate')
export class TransportGateController {
  constructor(
    @Inject(ENV) private readonly env: AppEnv,
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
  ) {}

  private async tenantFor(req: Request, forwardedHost?: string) {
    const host = resolveRequestHost(req, forwardedHost, {
      trustedHostSuffix: this.env.TRUSTED_HOST_SUFFIX,
    });
    const record = await this.registry.resolveActiveByHost(host);
    return record;
  }

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    log.error({ err }, 'transport_gate_failed');
    throw new InternalServerErrorException({
      code: 'TRANSPORT_UNAVAILABLE',
      message: 'Unable to complete this transport request',
    });
  }

  private tokenFrom(req: Request, bodyToken?: string): string {
    const header = req.headers['x-gate-token'];
    if (typeof header === 'string' && header.trim().length >= 16) return header.trim();
    return (bodyToken ?? '').trim();
  }

  @Post('identify')
  @HttpCode(200)
  async identify(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = TransportGateIdentifySchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid gate request' });
    }
    const record = await this.tenantFor(req, forwardedHost);
    try {
      if (parsed.data.kind === 'parent') {
        const session = await this.connections.withTenantClient(record, (c) =>
          createParentGateSession(c),
        );
        return { kind: 'parent' as const, token: session.token, expiresAt: session.expiresAt };
      }
      const staffKind = parsed.data.kind;
      return await this.connections.withTenantClient(record, (c) =>
        identifyGateStaff(c, {
          kind: staffKind,
          ...(parsed.data.uin ? { uin: parsed.data.uin } : {}),
          ...(parsed.data.phone ? { phone: parsed.data.phone } : {}),
        }),
      );
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('clock')
  @HttpCode(200)
  async clock(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = TransportGateClockSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid clock request' });
    }
    const record = await this.tenantFor(req, forwardedHost);
    try {
      return await this.connections.withTenantClient(record, (c) =>
        clockGateStaff(c, parsed.data.token, parsed.data.kind),
      );
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('student')
  @HttpCode(200)
  async student(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = TransportGateStudentSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid student request' });
    }
    const record = await this.tenantFor(req, forwardedHost);
    try {
      return await this.connections.withTenantClient(record, (c) =>
        recordGateStudentAction(c, parsed.data.token, {
          studentName: parsed.data.studentName,
          action: parsed.data.action,
        }),
      );
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('today')
  async today(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const token = this.tokenFrom(req);
    if (!token) throw new ForbiddenException({ code: 'GATE_SESSION', message: 'Gate session required' });
    const record = await this.tenantFor(req, forwardedHost);
    try {
      return await this.connections.withTenantClient(record, async (c) => {
        const session = await requireGateSession(c, token, ['driver', 'bus_coordinator']);
        if (!session.accountId) throw new TenantAccessError('GATE_FORBIDDEN', 'Not allowed');
        const today = await gateTodayList(c, session.accountId, session.kind);
        return { displayName: session.displayName, kind: session.kind, today };
      });
    } catch (err) {
      this.mapErr(err);
    }
  }
}
