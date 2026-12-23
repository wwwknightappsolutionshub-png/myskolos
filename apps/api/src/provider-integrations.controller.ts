import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Pool } from 'pg';
import type { AppEnv } from '@myskolos/contracts';
import {
  TenantAccessError,
  createProviderConfig,
  getProviderConfig,
  listProviderConfigs,
  listProviderEvents,
  listProviderSchoolMaps,
  listProviderTestRuns,
  listWhatsAppNumberRegistry,
  reactivateProviderConfig,
  runProviderConfigTest,
  setProviderSchoolEligibility,
  suspendProviderConfig,
  updateProviderConfig,
  writeCredentialAudit,
  type ProviderKind,
} from '@myskolos/db';
import { CONTROL_POOL, ENV } from './tenant.module.js';
import { resolvePlatformSessionForRequest } from './platform-session-resolve.js';
import { emitSecurityEvent } from './security-events.js';

const KINDS = new Set(['email', 'sms', 'whatsapp', 'web_push', 'education']);

@Controller('platform/integrations')
export class ProviderIntegrationsController {
  constructor(
    @Inject(ENV) private readonly env: AppEnv,
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
  ) {}

  private async requireOwner(req: Request): Promise<{ accountId: string }> {
    if (req.headers['x-platform-session']) {
      await this.auditDenial('provider.credential.access', 'PLATFORM_HEADER_AUTH_DISABLED');
      throw new ForbiddenException({ code: 'PLATFORM_HEADER_AUTH_DISABLED' });
    }
    const token = req.cookies?.[this.env.PLATFORM_SESSION_COOKIE_NAME] as string | undefined;
    if (!token) {
      await this.auditDenial('provider.credential.access', 'PLATFORM_AUTH_REQUIRED');
      throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    }
    const session = await resolvePlatformSessionForRequest(this.controlPool, token, this.env);
    if (!session || session.authLevel !== 'full') {
      await this.auditDenial('provider.credential.access', 'PLATFORM_AUTH_REQUIRED');
      throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    }
    return { accountId: session.accountId };
  }

  private async auditDenial(action: string, code: string): Promise<void> {
    try {
      await writeCredentialAudit(this.controlPool, {
        actorId: null,
        action,
        outcome: 'denied',
        target: action,
        code,
      });
    } catch {
      emitSecurityEvent('authz_denied', { code: 'CREDENTIAL_AUDIT_FAILED' });
    }
  }

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  private bodyOf(body: unknown): Record<string, unknown> {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return {};
    return body as Record<string, unknown>;
  }

  @Get()
  async list(@Req() req: Request, @Query('kind') kind?: string) {
    await this.requireOwner(req);
    const filter = kind && KINDS.has(kind) ? (kind as ProviderKind) : undefined;
    return { configs: await listProviderConfigs(this.controlPool, filter) };
  }

  @Get('whatsapp-numbers')
  async numbers(@Req() req: Request) {
    await this.requireOwner(req);
    return { numbers: await listWhatsAppNumberRegistry(this.controlPool) };
  }

  @Post()
  @HttpCode(201)
  async create(@Req() req: Request, @Body() body: unknown) {
    const owner = await this.requireOwner(req);
    const b = this.bodyOf(body);
    if (!KINDS.has(String(b.kind))) {
      throw new ForbiddenException({ code: 'PROVIDER_KIND_INVALID', message: 'Unknown provider kind' });
    }
    try {
      const config = await createProviderConfig(this.controlPool, {
        kind: String(b.kind) as ProviderKind,
        displayName: String(b.displayName ?? ''),
        actorAccountId: owner.accountId,
        ...(typeof b.providerType === 'string' ? { providerType: b.providerType } : {}),
        ...(b.accountRef !== undefined ? { accountRef: b.accountRef as string | null } : {}),
        ...(b.deliveryMethod !== undefined ? { deliveryMethod: b.deliveryMethod as string | null } : {}),
        ...(b.endpointUrl !== undefined ? { endpointUrl: b.endpointUrl as string | null } : {}),
        ...(b.smtpHost !== undefined ? { smtpHost: b.smtpHost as string | null } : {}),
        ...(b.smtpPort !== undefined ? { smtpPort: b.smtpPort == null ? null : Number(b.smtpPort) } : {}),
        ...(b.securityMode !== undefined ? { securityMode: b.securityMode as string | null } : {}),
        ...(b.senderName !== undefined ? { senderName: b.senderName as string | null } : {}),
        ...(b.senderEmail !== undefined ? { senderEmail: b.senderEmail as string | null } : {}),
        ...(b.replyTo !== undefined ? { replyTo: b.replyTo as string | null } : {}),
        ...(b.username !== undefined ? { username: b.username as string | null } : {}),
        ...(b.secretRef !== undefined ? { secretRef: b.secretRef as string | null } : {}),
        ...(b.webhookUrl !== undefined ? { webhookUrl: b.webhookUrl as string | null } : {}),
        ...(b.webhookSecretRef !== undefined ? { webhookSecretRef: b.webhookSecretRef as string | null } : {}),
        ...(b.timeoutMs !== undefined ? { timeoutMs: Number(b.timeoutMs) } : {}),
        ...(b.retryMax !== undefined ? { retryMax: Number(b.retryMax) } : {}),
        ...(b.rateLimitPerMinute !== undefined ? { rateLimitPerMinute: Number(b.rateLimitPerMinute) } : {}),
        ...(typeof b.testMode === 'boolean' ? { testMode: b.testMode } : {}),
        ...(typeof b.globalEnabled === 'boolean' ? { globalEnabled: b.globalEnabled } : {}),
        ...(typeof b.isCentral === 'boolean' ? { isCentral: b.isCentral } : {}),
        ...(typeof b.isSample === 'boolean' ? { isSample: b.isSample } : {}),
        ...(typeof b.environment === 'string' ? { environment: b.environment as 'development' } : {}),
        ...(b.countryRegion !== undefined ? { countryRegion: b.countryRegion as string | null } : {}),
        ...(b.defaultCountryCode !== undefined ? { defaultCountryCode: b.defaultCountryCode as string | null } : {}),
        ...(b.messageEncoding !== undefined ? { messageEncoding: b.messageEncoding as string | null } : {}),
        ...(b.segmentLimit !== undefined ? { segmentLimit: b.segmentLimit == null ? null : Number(b.segmentLimit) } : {}),
        ...(b.supportedMessageTypes !== undefined ? { supportedMessageTypes: b.supportedMessageTypes as string | null } : {}),
        ...(b.templateNotes !== undefined ? { templateNotes: b.templateNotes as string | null } : {}),
        ...(b.vapidPublicKey !== undefined ? { vapidPublicKey: b.vapidPublicKey as string | null } : {}),
        ...(b.vapidSubject !== undefined ? { vapidSubject: b.vapidSubject as string | null } : {}),
        ...(b.organisationName !== undefined ? { organisationName: b.organisationName as string | null } : {}),
        ...(b.category !== undefined ? { category: b.category as string | null } : {}),
        ...(b.authType !== undefined ? { authType: b.authType as string | null } : {}),
        ...(b.scopes !== undefined ? { scopes: b.scopes as string | null } : {}),
        ...(b.dataDirection !== undefined ? { dataDirection: b.dataDirection as string | null } : {}),
        ...(b.operations !== undefined ? { operations: b.operations as string | null } : {}),
        ...(b.syncFrequency !== undefined ? { syncFrequency: b.syncFrequency as string | null } : {}),
        ...(b.dataClassification !== undefined ? { dataClassification: b.dataClassification as string | null } : {}),
        ...(typeof b.approvalStatus === 'string' ? { approvalStatus: b.approvalStatus as 'unapproved' } : {}),
        ...(b.approvalEvidence !== undefined ? { approvalEvidence: b.approvalEvidence as string | null } : {}),
        ...(b.notes !== undefined ? { notes: b.notes as string | null } : {}),
      });
      return { config };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':id')
  async one(@Req() req: Request, @Param('id') id: string) {
    await this.requireOwner(req);
    try {
      const [config, events, tests, schools] = await Promise.all([
        getProviderConfig(this.controlPool, id),
        listProviderEvents(this.controlPool, id),
        listProviderTestRuns(this.controlPool, id),
        listProviderSchoolMaps(this.controlPool, id),
      ]);
      return { config, events, tests, schools };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch(':id')
  async patch(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const owner = await this.requireOwner(req);
    const b = this.bodyOf(body);
    try {
      const config = await updateProviderConfig(this.controlPool, id, {
        actorAccountId: owner.accountId,
        ...(typeof b.displayName === 'string' ? { displayName: b.displayName } : {}),
        ...(typeof b.providerType === 'string' ? { providerType: b.providerType } : {}),
        ...(b.accountRef !== undefined ? { accountRef: b.accountRef as string | null } : {}),
        ...(b.deliveryMethod !== undefined ? { deliveryMethod: b.deliveryMethod as string | null } : {}),
        ...(b.endpointUrl !== undefined ? { endpointUrl: b.endpointUrl as string | null } : {}),
        ...(b.smtpHost !== undefined ? { smtpHost: b.smtpHost as string | null } : {}),
        ...(b.smtpPort !== undefined ? { smtpPort: b.smtpPort == null ? null : Number(b.smtpPort) } : {}),
        ...(b.securityMode !== undefined ? { securityMode: b.securityMode as string | null } : {}),
        ...(b.senderName !== undefined ? { senderName: b.senderName as string | null } : {}),
        ...(b.senderEmail !== undefined ? { senderEmail: b.senderEmail as string | null } : {}),
        ...(b.replyTo !== undefined ? { replyTo: b.replyTo as string | null } : {}),
        ...(b.username !== undefined ? { username: b.username as string | null } : {}),
        ...(b.secretRef !== undefined ? { secretRef: b.secretRef as string | null } : {}),
        ...(b.webhookUrl !== undefined ? { webhookUrl: b.webhookUrl as string | null } : {}),
        ...(b.webhookSecretRef !== undefined ? { webhookSecretRef: b.webhookSecretRef as string | null } : {}),
        ...(b.timeoutMs !== undefined ? { timeoutMs: Number(b.timeoutMs) } : {}),
        ...(b.retryMax !== undefined ? { retryMax: Number(b.retryMax) } : {}),
        ...(b.rateLimitPerMinute !== undefined ? { rateLimitPerMinute: Number(b.rateLimitPerMinute) } : {}),
        ...(typeof b.testMode === 'boolean' ? { testMode: b.testMode } : {}),
        ...(typeof b.globalEnabled === 'boolean' ? { globalEnabled: b.globalEnabled } : {}),
        ...(typeof b.isCentral === 'boolean' ? { isCentral: b.isCentral } : {}),
        ...(typeof b.environment === 'string' ? { environment: b.environment as 'development' } : {}),
        ...(b.notes !== undefined ? { notes: b.notes as string | null } : {}),
        ...(b.senderName !== undefined ? {} : {}),
        ...(b.countryRegion !== undefined ? { countryRegion: b.countryRegion as string | null } : {}),
        ...(b.defaultCountryCode !== undefined ? { defaultCountryCode: b.defaultCountryCode as string | null } : {}),
        ...(b.messageEncoding !== undefined ? { messageEncoding: b.messageEncoding as string | null } : {}),
        ...(b.segmentLimit !== undefined ? { segmentLimit: b.segmentLimit == null ? null : Number(b.segmentLimit) } : {}),
        ...(b.supportedMessageTypes !== undefined ? { supportedMessageTypes: b.supportedMessageTypes as string | null } : {}),
        ...(b.templateNotes !== undefined ? { templateNotes: b.templateNotes as string | null } : {}),
        ...(b.vapidPublicKey !== undefined ? { vapidPublicKey: b.vapidPublicKey as string | null } : {}),
        ...(b.vapidSubject !== undefined ? { vapidSubject: b.vapidSubject as string | null } : {}),
        ...(b.organisationName !== undefined ? { organisationName: b.organisationName as string | null } : {}),
        ...(b.category !== undefined ? { category: b.category as string | null } : {}),
        ...(b.authType !== undefined ? { authType: b.authType as string | null } : {}),
        ...(b.scopes !== undefined ? { scopes: b.scopes as string | null } : {}),
        ...(b.dataDirection !== undefined ? { dataDirection: b.dataDirection as string | null } : {}),
        ...(b.operations !== undefined ? { operations: b.operations as string | null } : {}),
        ...(b.syncFrequency !== undefined ? { syncFrequency: b.syncFrequency as string | null } : {}),
        ...(b.dataClassification !== undefined ? { dataClassification: b.dataClassification as string | null } : {}),
        ...(typeof b.approvalStatus === 'string' ? { approvalStatus: b.approvalStatus as 'unapproved' } : {}),
        ...(b.approvalEvidence !== undefined ? { approvalEvidence: b.approvalEvidence as string | null } : {}),
      });
      return { config };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':id/test')
  @HttpCode(200)
  async test(@Req() req: Request, @Param('id') id: string) {
    const owner = await this.requireOwner(req);
    try {
      return await runProviderConfigTest(this.controlPool, id, owner.accountId);
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':id/suspend')
  @HttpCode(200)
  async suspend(@Req() req: Request, @Param('id') id: string) {
    const owner = await this.requireOwner(req);
    try {
      return { config: await suspendProviderConfig(this.controlPool, id, owner.accountId) };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  async reactivate(@Req() req: Request, @Param('id') id: string) {
    const owner = await this.requireOwner(req);
    try {
      return await reactivateProviderConfig(this.controlPool, id, owner.accountId);
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put(':id/schools/:tenantId')
  async mapSchool(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('tenantId') tenantId: string,
    @Body() body: unknown,
  ) {
    const owner = await this.requireOwner(req);
    const b = this.bodyOf(body);
    try {
      const schools = await setProviderSchoolEligibility(
        this.controlPool,
        id,
        tenantId,
        Boolean(b.eligible),
        owner.accountId,
      );
      return { schools };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
