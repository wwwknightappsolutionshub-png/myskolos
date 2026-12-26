import {
  BadRequestException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Patch,
  Post,
  Req,
  UnauthorizedException,
  Body,
  HttpCode,
  Param,
  Query,
  NotFoundException,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { EMAIL_PATTERN, tenantSupportMailto, type AppEnv } from '@myskolos/contracts';
import type { Pool } from 'pg';
import {
  TenantConnectionManager,
  TenantRegistry,
  TenantResolutionError,
  TenantProvisioner,
  ProvisioningError,
  resolveSession,
  requestSupportGrant,
  approveSupportGrant,
  revokeSupportGrant,
  assertActiveSupportGrant,
  listSupportGrants,
  listBreakGlassPendingRetrospectiveReview,
  recordBreakGlassRetrospectiveReview,
  TenantAccessError,
  hashPassword,
  newId,
  activatePlatformMfaForTests,
  getPlatformEmailSettings,
  upsertPlatformEmailSettings,
  toPublicEmailSettings,
  getPlatformMessagingSettings,
  upsertPlatformMessagingSettings,
  listTenantChannelFlags,
  setTenantChannelFlags,
  enqueuePushOutbox,
  accountHasRole,
  createInvitedSchoolOwner,
  createOwnerInviteToken,
  composePrimaryHost,
  normalizePrimaryHost,
  slugifyTenantLabel,
  listPlatformEmailTemplates,
  getPlatformEmailTemplate,
  createPlatformEmailTemplate,
  updatePlatformEmailTemplate,
  deletePlatformEmailTemplate,
  renderPlatformEmailTemplate,
  sampleMergeVars,
  toPublicEmailTemplate,
  getPlatformAccountSummary,
  writeCredentialAudit,
  type PlatformEmailMode,
  type SupportDataDomain,
} from '@myskolos/db';
import {
  PlatformEmailTemplateCreateSchema,
  PlatformEmailTemplatePreviewSchema,
  PlatformEmailTemplateUpdateSchema,
  PlatformMessagingUpsertSchema,
  SmsOutboxTestSendSchema,
  PushOutboxTestSendSchema,
} from '@myskolos/contracts';
import { createLogger } from '@myskolos/observability';
import {
  CONTROL_POOL,
  ENV,
  TENANT_CONNECTIONS,
  TENANT_PROVISIONER,
  TENANT_REGISTRY,
} from './tenant.module.js';
import { resolveRequestHost } from './host.js';
import { resolvePlatformSessionForRequest } from './platform-session-resolve.js';
import { emitSecurityEvent } from './security-events.js';
import { notifyPlatformSecurityAlert } from './platform-audit-alert-mail.js';
import {
  buildOwnerWelcomeEmail,
  dispatchTransactionalEmail,
  listEmailOutbox,
  readEmailOutboxMessage,
  renderSystemEmailTemplate,
} from './email-dispatch.js';
import { runEmailSettingsDeliveryTest } from './email-settings-test-delivery.js';
import { mapTransactionalEmailDelivery } from './monitoring-alert-mail.js';
import { buildOwnerWelcomeWhatsApp, dispatchWhatsAppOutbox } from './whatsapp-dispatch.js';
import {
  dispatchLabPush,
  dispatchLiveSms,
  listPushOutboxFiles,
  listSmsOutbox,
  readPushOutboxMessage,
  readSmsOutboxMessage,
} from './channel-dispatch.js';

const grantLog = createLogger('platform-support-grants');
const tenantLog = createLogger('platform-tenants');

function publicGrant(grant: {
  id: string;
  tenantId: string;
  requesterPlatformAccountId: string;
  approverPlatformAccountId: string | null;
  purpose: string;
  ticketRef: string;
  dataDomains: SupportDataDomain[];
  durationMinutes: number;
  status: string;
  startsAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  breakGlass: boolean;
  createdAt: Date;
}) {
  return {
    id: grant.id,
    tenantId: grant.tenantId,
    requesterId: grant.requesterPlatformAccountId,
    approverId: grant.approverPlatformAccountId,
    purpose: grant.purpose,
    ticketRef: grant.ticketRef,
    dataDomains: grant.dataDomains,
    durationMinutes: grant.durationMinutes,
    status: grant.status,
    startsAt: grant.startsAt.toISOString(),
    expiresAt: grant.expiresAt.toISOString(),
    revokedAt: grant.revokedAt?.toISOString() ?? null,
    breakGlass: grant.breakGlass,
    createdAt: grant.createdAt.toISOString(),
  };
}

/**
 * Platform-administrator routes. School sessions must never gain access.
 * Human operators require a full platform MFA session cookie — header stubs are rejected.
 * School-record support access requires an approved OD-13 support grant (not platform role alone).
 */
@Controller('platform')
export class PlatformController {
  constructor(
    @Inject(ENV) private readonly env: AppEnv,
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
    @Inject(TENANT_PROVISIONER) private readonly provisioner: TenantProvisioner,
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

  private async credentialSession(req: Request, forwardedHost: string | undefined, action: string) {
    try {
      await this.assertNotSchoolSession(req, forwardedHost);
      return await this.requireFullPlatformSession(req);
    } catch (err) {
      let code = 'CREDENTIAL_ACCESS_DENIED';
      if (err instanceof UnauthorizedException || err instanceof ForbiddenException) {
        const body = err.getResponse();
        if (body && typeof body === 'object' && 'code' in body && typeof body.code === 'string') {
          code = body.code;
        }
      }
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
      throw err;
    }
  }

  private mapGrantError(err: unknown): never {
    if (err instanceof TenantAccessError) {
      if (err.code === 'GRANT_NOT_FOUND' || err.code === 'GRANT_TENANT_UNKNOWN') {
        throw new NotFoundException({ code: err.code, message: err.message });
      }
      if (
        err.code === 'GRANT_INVALID' ||
        err.code === 'GRANT_SCOPE_INVALID' ||
        err.code === 'GRANT_DURATION' ||
        err.code === 'GRANT_BREAK_GLASS_INCIDENT'
      ) {
        throw new BadRequestException({ code: err.code, message: err.message });
      }
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get('tenants')
  async listTenants(
    @Req() req: Request,
    @Query('q') q?: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    const needle = String(q ?? '').trim().slice(0, 80);
    const result = needle
      ? await this.controlPool.query(
          `SELECT id, slug, lifecycle_state, primary_host, created_at
           FROM tenants
           WHERE position(lower($1) in lower(slug)) > 0
              OR position(lower($1) in lower(primary_host)) > 0
           ORDER BY created_at DESC LIMIT 100`,
          [needle],
        )
      : await this.controlPool.query(
          `SELECT id, slug, lifecycle_state, primary_host, created_at FROM tenants ORDER BY created_at DESC LIMIT 100`,
        );
    return { tenants: result.rows };
  }

  /**
   * Provision a new school (control-plane). Full platform MFA session required.
   * Lab/local allowed; production needs ALLOW_PROD_PROVISIONING=1.
   */
  @Post('tenants')
  @HttpCode(201)
  async createTenant(
    @Req() req: Request,
    @Body()
    body: {
      displayName?: string;
      slug?: string;
      primaryHost?: string;
      ownerName?: string;
      ownerEmail?: string;
      ownerPhone?: string;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    const principal = await this.requireFullPlatformSession(req);

    if (this.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_PROVISIONING !== '1') {
      throw new ForbiddenException({
        code: 'PROVISIONING_DISABLED',
        message: 'Production provisioning requires explicit operational enablement',
      });
    }

    const displayName = String(body.displayName ?? '').trim();
    const slugInput = body.slug ? String(body.slug).trim() : undefined;
    const ownerName = String(body.ownerName ?? '').trim();
    const ownerEmail = String(body.ownerEmail ?? '').trim().toLowerCase();
    const ownerPhone = String(body.ownerPhone ?? '').trim();
    if (!displayName) {
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'School display name is required',
      });
    }
    if (!ownerName || !ownerEmail || !ownerPhone) {
      throw new BadRequestException({
        code: 'OWNER_REQUIRED',
        message: 'School owner name, email and phone are required',
      });
    }

    // Permanent heal: empty / ".test.localhost" hosts are derived from slug (Target A).
    const slugLabel = slugifyTenantLabel(slugInput || displayName);
    if (!slugLabel) {
      throw new BadRequestException({
        code: 'INVALID_SLUG',
        message: 'Could not derive a slug from the school name',
      });
    }
    const primaryHost = normalizePrimaryHost({
      primaryHost: String(body.primaryHost ?? ''),
      slug: slugLabel,
      trustedHostSuffix: this.env.TRUSTED_HOST_SUFFIX || '.localhost',
    });
    if (!primaryHost) {
      throw new BadRequestException({
        code: 'INVALID_HOST',
        message: `Use a host like ${composePrimaryHost(slugLabel, this.env.TRUSTED_HOST_SUFFIX || '.localhost')}`,
      });
    }

    try {
      const tenant = await this.provisioner.provision({
        displayName,
        slug: slugLabel,
        primaryHost,
      });

      let invite: {
        owner: { id: string; emailNormalized: string };
        token: { token: string; expiresAt: Date };
      } | null = null;
      let inviteError: string | null = null;
      try {
        invite = await this.connections.withTenantClient(tenant, async (client) => {
          const owner = await createInvitedSchoolOwner(client, {
            email: ownerEmail,
            displayName: ownerName,
            phoneE164: ownerPhone,
          });
          const token = await createOwnerInviteToken(client, owner.id);
          return { owner, token };
        });
      } catch (inviteErr) {
        // School DB already exists — do not present as a host error or roll back silently.
        inviteError =
          inviteErr instanceof TenantAccessError
            ? inviteErr.message
            : inviteErr instanceof Error
              ? inviteErr.message
              : 'Owner invite failed after provision';
        tenantLog.warn({
          event: 'PLATFORM_TENANT_OWNER_INVITE_FAILED',
          tenantId: tenant.id,
          slug: tenant.slug,
          detail: inviteError,
        });
      }

      let emailResult: { status: string } = { status: 'skipped' };
      let waResult: { status: string } = { status: 'skipped' };
      if (invite) {
        const mail = buildOwnerWelcomeEmail({
          schoolHost: tenant.primaryHost,
          schoolName: displayName,
          ownerName,
          token: invite.token.token,
        });
        const templated = await renderSystemEmailTemplate(
          this.controlPool,
          'new_tenant_registration',
          {
            schoolName: displayName,
            ownerName,
            activateUrl: mail.activateUrl,
            supportUrl: tenantSupportMailto(this.env),
          },
        );
        emailResult = await dispatchTransactionalEmail(this.controlPool, {
          to: ownerEmail,
          subject: templated?.subject ?? mail.subject,
          text: templated?.text ?? mail.text,
          ...(templated?.html ? { html: templated.html } : {}),
          purpose: 'owner_welcome',
        });
        const waText = buildOwnerWelcomeWhatsApp({
          schoolHost: tenant.primaryHost,
          schoolName: displayName,
          ownerName,
          token: invite.token.token,
        });
        waResult = await dispatchWhatsAppOutbox({
          toPhone: ownerPhone,
          text: waText,
          purpose: 'owner_welcome',
          tenantId: tenant.id,
          controlPool: this.controlPool,
        });
      }

      await this.controlPool.query(
        `INSERT INTO audit_events (id, actor_type, actor_id, tenant_id, action, outcome, meta)
         VALUES ($1, 'platform', $2, $3, $4, $5, $6::jsonb)`,
        [
          newId(),
          principal.accountId,
          tenant.id,
          'platform.tenant.provision',
          invite ? 'success' : 'partial',
          JSON.stringify({
            slug: tenant.slug,
            primaryHost: tenant.primaryHost,
            lifecycleState: tenant.lifecycleState,
            ownerAccountId: invite?.owner.id ?? null,
            emailDispatch: emailResult.status,
            whatsappDispatch: waResult.status,
            ownerInviteError: inviteError,
          }),
        ],
      );
      tenantLog.warn({
        event: 'PLATFORM_TENANT_PROVISIONED',
        tenantId: tenant.id,
        slug: tenant.slug,
        actorId: principal.accountId,
        emailDispatch: emailResult.status,
        whatsappDispatch: waResult.status,
        ownerInvite: invite ? 'ok' : 'failed',
      });

      if (
        process.env.TEST_EXPOSE_RESET_TOKENS === '1' &&
        this.env.NODE_ENV !== 'production' &&
        res &&
        invite
      ) {
        res.setHeader('x-test-owner-invite-token', invite.token.token);
      }

      return {
        tenant: {
          id: tenant.id,
          slug: tenant.slug,
          primary_host: tenant.primaryHost,
          lifecycle_state: tenant.lifecycleState,
          created_at: new Date().toISOString(),
        },
        owner: invite
          ? {
              accountId: invite.owner.id,
              email: invite.owner.emailNormalized,
              inviteExpiresAt: invite.token.expiresAt.toISOString(),
            }
          : null,
        ownerInviteError: inviteError,
        messaging: {
          email: emailResult.status,
          whatsapp: waResult.status,
          note: 'WhatsApp uses lab outbox until OD-09 vendor is selected',
        },
      };
    } catch (err) {
      if (err instanceof ProvisioningError) {
        throw new BadRequestException({ code: err.code, message: err.message });
      }
      if (err instanceof TenantAccessError) {
        throw new BadRequestException({ code: err.code, message: err.message });
      }
      const pgCode =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: string }).code ?? '')
          : '';
      if (pgCode === '23505') {
        throw new BadRequestException({
          code: 'TENANT_EXISTS',
          message:
            'A school with this slug or host already exists. Pick a different school name/slug.',
        });
      }
      throw err;
    }
  }

  /**
   * Request a support grant (pending) or break-glass (approved with incident ID).
   * Does not accept body approverId — ordinary dual-control uses POST .../approve.
   */
  @Post('support-grants')
  @HttpCode(201)
  async createGrant(
    @Req() req: Request,
    @Body()
    body: {
      tenantId?: string;
      purpose?: string;
      ticketRef?: string;
      durationMinutes?: number;
      dataDomains?: string[];
      breakGlass?: boolean;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    const principal = await this.requireFullPlatformSession(req);
    try {
      const grant = await requestSupportGrant(this.controlPool, {
        tenantId: String(body.tenantId ?? ''),
        requesterId: principal.accountId,
        purpose: String(body.purpose ?? ''),
        ticketRef: String(body.ticketRef ?? ''),
        durationMinutes: Number(body.durationMinutes ?? 60),
        dataDomains: Array.isArray(body.dataDomains) ? body.dataDomains : ['tenant_operations'],
        breakGlass: Boolean(body.breakGlass),
      });
      grantLog.warn({
        event: grant.breakGlass ? 'SUPPORT_GRANT_BREAK_GLASS' : 'SUPPORT_GRANT_REQUESTED',
        grantId: grant.id,
        tenantId: grant.tenantId,
        breakGlass: grant.breakGlass,
        status: grant.status,
      });
      emitSecurityEvent(grant.breakGlass ? 'break_glass_event' : 'support_grant_event', {
        code: grant.breakGlass ? 'SUPPORT_GRANT_BREAK_GLASS' : 'SUPPORT_GRANT_REQUESTED',
        tenantId: grant.tenantId,
        grantId: grant.id,
      });
      void notifyPlatformSecurityAlert(this.controlPool, grant.breakGlass ? 'break_glass_event' : 'support_grant_event', {
        code: grant.breakGlass ? 'SUPPORT_GRANT_BREAK_GLASS' : 'SUPPORT_GRANT_REQUESTED',
        tenantId: grant.tenantId,
        grantId: grant.id,
      });
      return publicGrant(grant);
    } catch (err) {
      this.mapGrantError(err);
    }
  }

  @Get('support-grants')
  async listGrants(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    const grants = await listSupportGrants(this.controlPool, { limit: 50 });
    return { grants: grants.map(publicGrant) };
  }

  @Post('support-grants/:grantId/approve')
  @HttpCode(200)
  async approveGrant(
    @Req() req: Request,
    @Param('grantId') grantId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    const principal = await this.requireFullPlatformSession(req);
    try {
      const grant = await approveSupportGrant(this.controlPool, {
        grantId,
        approverId: principal.accountId,
      });
      grantLog.warn({
        event: 'SUPPORT_GRANT_APPROVED',
        grantId: grant.id,
        tenantId: grant.tenantId,
        approverId: principal.accountId,
      });
      return publicGrant(grant);
    } catch (err) {
      this.mapGrantError(err);
    }
  }

  @Post('support-grants/:grantId/revoke')
  @HttpCode(200)
  async revokeGrant(
    @Req() req: Request,
    @Param('grantId') grantId: string,
    @Body() body: { reason?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    const principal = await this.requireFullPlatformSession(req);
    try {
      const grant = await revokeSupportGrant(this.controlPool, {
        grantId,
        actorId: principal.accountId,
        reason: String(body.reason ?? ''),
      });
      grantLog.warn({
        event: 'SUPPORT_GRANT_REVOKED',
        grantId: grant.id,
        tenantId: grant.tenantId,
        actorId: principal.accountId,
      });
      return publicGrant(grant);
    } catch (err) {
      this.mapGrantError(err);
    }
  }

  /**
   * Break-glass grants past the one-business-day retrospective SLA without independent review.
   * Plain meaning: emergency access that still needs a second person to sign off after the fact.
   */
  @Get('support-grants/break-glass/pending-retrospective')
  async listBreakGlassPendingRetrospective(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    const grants = await listBreakGlassPendingRetrospectiveReview(this.controlPool, { limit: 50 });
    return { grants: grants.map(publicGrant) };
  }

  @Post('support-grants/:grantId/retrospective-review')
  @HttpCode(200)
  async recordBreakGlassRetrospective(
    @Req() req: Request,
    @Param('grantId') grantId: string,
    @Body() body: { notes?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    const principal = await this.requireFullPlatformSession(req);
    try {
      const grant = await recordBreakGlassRetrospectiveReview(this.controlPool, {
        grantId,
        reviewerId: principal.accountId,
        notes: String(body.notes ?? ''),
      });
      grantLog.warn({
        event: 'SUPPORT_GRANT_BREAK_GLASS_RETROSPECTIVE',
        grantId: grant.id,
        tenantId: grant.tenantId,
        reviewerId: principal.accountId,
      });
      emitSecurityEvent('break_glass_event', {
        code: 'SUPPORT_GRANT_BREAK_GLASS_RETROSPECTIVE',
        tenantId: grant.tenantId,
        grantId: grant.id,
      });
      void notifyPlatformSecurityAlert(this.controlPool, 'break_glass_event', {
        code: 'SUPPORT_GRANT_BREAK_GLASS_RETROSPECTIVE',
        tenantId: grant.tenantId,
        grantId: grant.id,
      });
      return publicGrant(grant);
    } catch (err) {
      this.mapGrantError(err);
    }
  }

  /** Provider-neutral transactional email settings (Phase 0: dashboard-configurable). */
  @Get('email-settings')
  async getEmailSettings(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    await this.credentialSession(req, forwardedHost, 'platform.email.settings.read');
    const settings = await getPlatformEmailSettings(this.controlPool);
    return toPublicEmailSettings(settings);
  }

  /** Lab outbox index — filenames as ids, never filesystem paths. */
  @Get('email-outbox')
  async listEmailOutboxMessages(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    return listEmailOutbox();
  }

  @Get('email-outbox/message')
  async getEmailOutboxMessage(
    @Req() req: Request,
    @Query('id') id: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    const opened = readEmailOutboxMessage(id ?? '');
    if (opened.status === 'invalid') {
      throw new BadRequestException({ code: 'EMAIL_OUTBOX_ID_INVALID' });
    }
    if (opened.status === 'not_found') {
      throw new NotFoundException({ code: 'EMAIL_OUTBOX_NOT_FOUND' });
    }
    return opened.item;
  }

  @Get('messaging-settings')
  async getMessagingSettings(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    await this.credentialSession(req, forwardedHost, 'platform.messaging.settings.read');
    return getPlatformMessagingSettings(this.controlPool);
  }

  @Post('messaging-settings')
  @HttpCode(200)
  async putMessagingSettings(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const principal = await this.credentialSession(req, forwardedHost, 'platform.messaging.credential.update');
    const parsed = PlatformMessagingUpsertSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'MESSAGING_SETTINGS_INVALID', issues: parsed.error.issues });
    }
    try {
      return await upsertPlatformMessagingSettings(this.controlPool, {
        actorAccountId: principal.accountId,
        smsAdapter: parsed.data.smsAdapter,
        smsPlatformEnabled: parsed.data.smsPlatformEnabled,
        smsSenderId: parsed.data.smsSenderId,
        smsAccountSidSecretRef: parsed.data.smsAccountSidSecretRef,
        smsAuthSecretRef: parsed.data.smsAuthSecretRef,
        smsCustomUrl: parsed.data.smsCustomUrl,
        smsCustomSecretRef: parsed.data.smsCustomSecretRef,
        waPlatformEnabled: parsed.data.waPlatformEnabled,
        waCustomUrl: parsed.data.waCustomUrl,
        waCustomSecretRef: parsed.data.waCustomSecretRef,
        pushAdapter: parsed.data.pushAdapter,
        pushPlatformEnabled: parsed.data.pushPlatformEnabled,
        vapidPublicKey: parsed.data.vapidPublicKey,
        vapidPrivateSecretRef: parsed.data.vapidPrivateSecretRef,
        vapidSubject: parsed.data.vapidSubject,
      });
    } catch (err) {
      if (err instanceof TenantAccessError) {
        if (
          err.code === 'SMS_CUSTOM_INCOMPLETE' ||
          err.code === 'SMS_TWILIO_INCOMPLETE' ||
          err.code === 'SMS_ADAPTER_INVALID' ||
          err.code === 'MESSAGING_SECRET_REF_INVALID' ||
          err.code === 'PUSH_VAPID_INCOMPLETE' ||
          err.code === 'PUSH_ADAPTER_INVALID'
        ) {
          throw new BadRequestException({ code: err.code, message: err.message });
        }
        throw new ForbiddenException({ code: err.code, message: err.message });
      }
      throw err;
    }
  }

  @Get('sms-outbox')
  async listSmsOutboxMessages(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    return listSmsOutbox();
  }

  @Get('sms-outbox/message')
  async getSmsOutboxMessage(
    @Req() req: Request,
    @Query('id') id: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    const opened = readSmsOutboxMessage(id ?? '');
    if (opened.status === 'invalid') {
      throw new BadRequestException({ code: 'SMS_OUTBOX_ID_INVALID' });
    }
    if (opened.status === 'not_found') {
      throw new NotFoundException({ code: 'SMS_OUTBOX_NOT_FOUND' });
    }
    return opened.item;
  }

  @Get('push-outbox')
  async listPushOutboxMessages(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    return listPushOutboxFiles();
  }

  @Get('push-outbox/message')
  async getPushOutboxMessage(
    @Req() req: Request,
    @Query('id') id: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    const opened = readPushOutboxMessage(id ?? '');
    if (opened.status === 'invalid') {
      throw new BadRequestException({ code: 'PUSH_OUTBOX_ID_INVALID' });
    }
    if (opened.status === 'not_found') {
      throw new NotFoundException({ code: 'PUSH_OUTBOX_NOT_FOUND' });
    }
    return opened.item;
  }

  @Post('push-outbox/test-send')
  @HttpCode(200)
  async testSendPush(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    const parsed = PushOutboxTestSendSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'PUSH_TEST_INVALID', issues: parsed.error.issues });
    }
    const tenant = await this.registry.getById(parsed.data.tenantId);
    if (!tenant || tenant.lifecycleState !== 'ACTIVE') {
      throw new NotFoundException({ code: 'TENANT_NOT_FOUND' });
    }
    try {
      await this.connections.withTenantClient(tenant, async (c) => {
        const admin = await accountHasRole(c, parsed.data.accountId, 'school_admin');
        if (!admin) {
          throw new TenantAccessError(
            'PUSH_AUDIENCE_DENIED',
            'Platform push test-send is limited to school admin accounts',
          );
        }
        await enqueuePushOutbox(c, { accountId: parsed.data.accountId, kind: 'platform_broadcast' });
      });
    } catch (err) {
      if (err instanceof TenantAccessError) {
        throw new ForbiddenException({ code: err.code, message: err.message });
      }
      throw err;
    }
    const result = await dispatchLabPush(
      this.controlPool,
      parsed.data.tenantId,
      parsed.data.accountId,
      'platform_push_test',
    );
    return { result };
  }

  @Post('sms-outbox/test-send')
  @HttpCode(200)
  async testSendSms(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    const parsed = SmsOutboxTestSendSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'SMS_TEST_INVALID', issues: parsed.error.issues });
    }
    const result = await dispatchLiveSms(
      this.controlPool,
      parsed.data.tenantId,
      parsed.data.to,
      parsed.data.text,
      'platform_sms_test',
    );
    return {
      result,
      note: 'Target A lab SMS — outbox/generic adapter per settings; not production delivery proof',
    };
  }

  @Get('messaging-tenants')
  async messagingTenants(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    return { tenants: await listTenantChannelFlags(this.controlPool) };
  }

  @Post('messaging-tenants/:tenantId')
  @HttpCode(200)
  async patchMessagingTenant(
    @Req() req: Request,
    @Param('tenantId') tenantId: string,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    try {
      const tenant = await setTenantChannelFlags(this.controlPool, {
        tenantId,
        smsEnabled: typeof body.smsEnabled === 'boolean' ? body.smsEnabled : undefined,
        whatsappEnabled: typeof body.whatsappEnabled === 'boolean' ? body.whatsappEnabled : undefined,
        emailAllowed: typeof body.emailAllowed === 'boolean' ? body.emailAllowed : undefined,
        webPushAllowed: typeof body.webPushAllowed === 'boolean' ? body.webPushAllowed : undefined,
      });
      return { tenant };
    } catch (err) {
      if (err instanceof TenantAccessError) {
        throw new ForbiddenException({ code: err.code, message: err.message });
      }
      throw err;
    }
  }

  /**
   * Sweep day-3 / day-7 incomplete setup reminders for all ACTIVE tenants.
   * Email/WhatsApp are outbox or SMTP per settings — not live WA Business proof (OD-09).
   */
  @Post('operations/onboarding-reminders/sweep')
  @HttpCode(200)
  async sweepOnboardingReminders(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    const { sweepAllActiveOnboardingReminders } = await import('./onboarding-reminder-sweep.js');
    const result = await sweepAllActiveOnboardingReminders({
      controlPool: this.controlPool,
      connections: this.connections,
    });
    const { sweepTransportReminders } = await import('./transport-reminder-sweep.js');
    const transport = await sweepTransportReminders({
      controlPool: this.controlPool,
      connections: this.connections,
    });
    return {
      transport,
      ...result,
      note: 'Target A: email/WhatsApp may be outbox-only; not production delivery evidence',
    };
  }

  @Get('email-templates')
  async listEmailTemplates(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    const templates = await listPlatformEmailTemplates(this.controlPool);
    return { templates: templates.map(toPublicEmailTemplate) };
  }

  @Get('email-templates/:id')
  async getEmailTemplate(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    const template = await getPlatformEmailTemplate(this.controlPool, id);
    if (!template) throw new NotFoundException({ code: 'EMAIL_TEMPLATE_NOT_FOUND' });
    return toPublicEmailTemplate(template);
  }

  @Post('email-templates')
  @HttpCode(201)
  async createEmailTemplate(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    const principal = await this.requireFullPlatformSession(req);
    const parsed = PlatformEmailTemplateCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'EMAIL_TEMPLATE_INVALID', issues: parsed.error.issues });
    }
    try {
      const created = await createPlatformEmailTemplate(this.controlPool, {
        ...parsed.data,
        actorAccountId: principal.accountId,
      });
      return toPublicEmailTemplate(created);
    } catch (err) {
      if (err instanceof TenantAccessError) {
        if (err.code === 'EMAIL_TEMPLATE_SLUG_TAKEN') {
          throw new BadRequestException({ code: err.code, message: err.message });
        }
        throw new ForbiddenException({ code: err.code, message: err.message });
      }
      throw err;
    }
  }

  @Patch('email-templates/:id')
  @HttpCode(200)
  async patchEmailTemplate(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    const principal = await this.requireFullPlatformSession(req);
    const parsed = PlatformEmailTemplateUpdateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'EMAIL_TEMPLATE_INVALID', issues: parsed.error.issues });
    }
    try {
      const updated = await updatePlatformEmailTemplate(this.controlPool, id, {
        ...parsed.data,
        actorAccountId: principal.accountId,
      });
      return toPublicEmailTemplate(updated);
    } catch (err) {
      if (err instanceof TenantAccessError) {
        if (err.code === 'EMAIL_TEMPLATE_NOT_FOUND') {
          throw new NotFoundException({ code: err.code, message: err.message });
        }
        throw new BadRequestException({ code: err.code, message: err.message });
      }
      throw err;
    }
  }

  @Delete('email-templates/:id')
  @HttpCode(200)
  async removeEmailTemplate(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    try {
      await deletePlatformEmailTemplate(this.controlPool, id);
      return { deleted: true };
    } catch (err) {
      if (err instanceof TenantAccessError) {
        if (err.code === 'EMAIL_TEMPLATE_NOT_FOUND') {
          throw new NotFoundException({ code: err.code, message: err.message });
        }
        throw new ForbiddenException({ code: err.code, message: err.message });
      }
      throw err;
    }
  }

  @Post('email-templates/:id/preview')
  @HttpCode(200)
  async previewEmailTemplate(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    const parsed = PlatformEmailTemplatePreviewSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException({ code: 'EMAIL_TEMPLATE_INVALID', issues: parsed.error.issues });
    }
    const template = await getPlatformEmailTemplate(this.controlPool, id);
    if (!template) throw new NotFoundException({ code: 'EMAIL_TEMPLATE_NOT_FOUND' });
    const vars = { ...sampleMergeVars(), ...(parsed.data.vars ?? {}) };
    return renderPlatformEmailTemplate(template, vars);
  }

  @Post('email-templates/:id/test-send')
  @HttpCode(200)
  async testSendEmailTemplate(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    const principal = await this.requireFullPlatformSession(req);
    const template = await getPlatformEmailTemplate(this.controlPool, id);
    if (!template) throw new NotFoundException({ code: 'EMAIL_TEMPLATE_NOT_FOUND' });
    const account = await getPlatformAccountSummary(this.controlPool, principal.accountId);
    if (!account?.email) {
      throw new BadRequestException({ code: 'EMAIL_TEMPLATE_NO_RECIPIENT' });
    }
    const rendered = renderPlatformEmailTemplate(template, sampleMergeVars());
    const result = await dispatchTransactionalEmail(this.controlPool, {
      to: account.email,
      subject: `[TEST] ${rendered.subject}`,
      text: rendered.text,
      ...(rendered.html ? { html: rendered.html } : {}),
      purpose: `email_template_test_${template.slug}`,
    });
    const delivery = mapTransactionalEmailDelivery(result);
    return {
      ...delivery,
      to: account.email,
      note: 'Target A test send — outbox/smtp per settings; not production delivery proof',
    };
  }

  @Post('email-settings')
  @HttpCode(200)
  async putEmailSettings(
    @Req() req: Request,
    @Body()
    body: {
      mode?: string;
      fromAddress?: string | null;
      smtpHost?: string | null;
      smtpPort?: number | null;
      smtpUser?: string | null;
      smtpPasswordSecretRef?: string | null;
      smtpSecure?: boolean;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const principal = await this.credentialSession(req, forwardedHost, 'platform.email.settings.update');
    const mode = String(body.mode ?? '') as PlatformEmailMode;
    if (!['disabled', 'outbox', 'smtp'].includes(mode)) {
      throw new BadRequestException({ code: 'EMAIL_MODE_INVALID' });
    }
    try {
      const settings = await upsertPlatformEmailSettings(this.controlPool, {
        mode,
        fromAddress: body.fromAddress ?? null,
        smtpHost: body.smtpHost ?? null,
        smtpPort: body.smtpPort ?? null,
        smtpUser: body.smtpUser ?? null,
        smtpPasswordSecretRef: body.smtpPasswordSecretRef ?? null,
        smtpSecure: body.smtpSecure ?? true,
        actorAccountId: principal.accountId,
      });
      return toPublicEmailSettings(settings);
    } catch (err) {
      if (err instanceof TenantAccessError) {
        if (err.code === 'EMAIL_SMTP_INCOMPLETE' || err.code === 'EMAIL_SECRET_REF_INVALID' || err.code === 'EMAIL_MODE_INVALID') {
          throw new BadRequestException({ code: err.code, message: err.message });
        }
        throw new ForbiddenException({ code: err.code, message: err.message });
      }
      throw err;
    }
  }

  @Post('email-settings/test-delivery')
  @HttpCode(200)
  async testEmailSettingsDelivery(
    @Req() req: Request,
    @Body() body: { to?: string | null },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const principal = await this.credentialSession(req, forwardedHost, 'platform.email.settings.update');
    const account = await getPlatformAccountSummary(this.controlPool, principal.accountId);
    if (!account?.email) {
      throw new BadRequestException({ code: 'EMAIL_TEST_NO_RECIPIENT' });
    }
    const operatorEmail = account.email.trim().toLowerCase();
    const requested =
      typeof body.to === 'string' && body.to.trim().length > 0
        ? body.to.trim().toLowerCase()
        : operatorEmail;
    if (requested !== operatorEmail) {
      throw new ForbiddenException({
        code: 'EMAIL_TEST_RECIPIENT_DENIED',
        message: 'Test delivery may only be sent to your own platform account email',
      });
    }
    if (!EMAIL_PATTERN.test(operatorEmail)) {
      throw new BadRequestException({ code: 'EMAIL_TEST_RECIPIENT_INVALID' });
    }
    return runEmailSettingsDeliveryTest(this.controlPool, operatorEmail);
  }

  @Post('support-grants/assert')
  @HttpCode(200)
  async assertGrant(
    @Req() req: Request,
    @Body() body: { tenantId?: string; requiredDomain?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    const principal = await this.requireFullPlatformSession(req);
    try {
      const grant = await assertActiveSupportGrant(this.controlPool, {
        tenantId: String(body.tenantId ?? ''),
        platformAccountId: principal.accountId,
        ...(body.requiredDomain ? { requiredDomain: body.requiredDomain } : {}),
        recordUse: true,
      });
      return { ok: true, grantId: grant.id, dataDomains: grant.dataDomains };
    } catch (err) {
      this.mapGrantError(err);
    }
  }

  /**
   * Real school-DB support touch path: requires active grant with tenant_operations domain.
   * Returns non-PII operational counts only (OD-43 synthetic-friendly).
   */
  @Get('support/tenants/:tenantId/overview')
  async supportTenantOverview(
    @Req() req: Request,
    @Param('tenantId') tenantId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    const principal = await this.requireFullPlatformSession(req);
    try {
      await assertActiveSupportGrant(this.controlPool, {
        tenantId,
        platformAccountId: principal.accountId,
        requiredDomain: 'tenant_operations',
        recordUse: true,
      });
    } catch (err) {
      this.mapGrantError(err);
    }

    const tenant = await this.registry.getById(tenantId);
    if (!tenant || tenant.lifecycleState !== 'ACTIVE') {
      throw new NotFoundException({ code: 'TENANT_NOT_FOUND' });
    }

    const accountCount = await this.connections.withTenantClient(tenant, async (client) => {
      const r = await client.query(`SELECT count(*)::int AS c FROM school_accounts`);
      return Number(r.rows[0]?.c ?? 0);
    });

    grantLog.warn({
      event: 'SUPPORT_GRANT_SCHOOL_ACCESS',
      tenantId: tenant.id,
      actorId: principal.accountId,
      domain: 'tenant_operations',
    });

    return {
      tenantId: tenant.id,
      slug: tenant.slug,
      lifecycleState: tenant.lifecycleState,
      primaryHost: tenant.primaryHost,
      accountCount,
    };
  }

  /**
   * Dev/test helper to seed a platform account.
   * Does not enable MFA — login yields enrollment_required until TOTP confirm.
   * Disabled in production. Never accepts x-platform-session as privilege.
   */
  @Post('dev/seed-platform-account')
  @HttpCode(201)
  async seedPlatform(@Req() req: Request, @Body() body: { email?: string; password?: string }) {
    if (this.env.NODE_ENV === 'production') {
      throw new ForbiddenException({ code: 'DISABLED_IN_PRODUCTION' });
    }
    this.rejectLegacyHeader(req);
    const id = newId();
    const passwordHash = await hashPassword(String(body.password ?? 'Platform-Admin-99!'));
    await this.controlPool.query(
      `INSERT INTO platform_accounts (id, email_normalized, password_hash, status, mfa_enabled)
       VALUES ($1, $2, $3, 'active', false)`,
      [id, String(body.email ?? '').toLowerCase(), passwordHash],
    );
    return { id };
  }

  /**
   * Dev/test only: activate MFA with a known secret after seed.
   * Not a network MFA bypass — requires local NODE_ENV and does not issue a session.
   */
  @Post('dev/activate-platform-mfa')
  @HttpCode(200)
  async activateMfaForDev(
    @Req() req: Request,
    @Body() body: { accountId?: string; emailLabel?: string },
  ) {
    if (this.env.NODE_ENV === 'production') {
      throw new ForbiddenException({ code: 'DISABLED_IN_PRODUCTION' });
    }
    this.rejectLegacyHeader(req);
    const accountId = String(body.accountId ?? '');
    if (!accountId) throw new ForbiddenException({ code: 'VALIDATION_FAILED' });
    const activated = await activatePlatformMfaForTests(this.controlPool, {
      accountId,
      encryptionKey: this.env.APP_ENCRYPTION_KEY,
      emailLabel: String(body.emailLabel ?? 'platform@test.local'),
    });
    return { ok: true, totpSecret: activated.secretBase32 };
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
}
