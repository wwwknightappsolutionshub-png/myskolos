import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UnauthorizedException,
  ForbiddenException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { AppEnv } from '@myskolos/contracts';
import {
  mfaAdminResetSchema,
  mfaChallengeRecoverySchema,
  mfaChallengeTotpSchema,
  mfaEnrollConfirmSchema,
  StaffInviteConsumeSchema,
  schoolPasswordChangeSchema,
} from '@myskolos/contracts';
import {
  TenantConnectionManager,
  TenantRegistry,
  TenantResolutionError,
  TenantAccessError,
  loginSchoolAccount,
  logoutSession,
  createSchoolAccount,
  createPasswordResetToken,
  consumePasswordResetToken,
  createMagicLinkToken,
  consumeMagicLinkLogin,
  getAccountSummary,
  createMfaChallenge,
  startMfaEnrollment,
  confirmMfaEnrollment,
  verifyMfaChallengeTotp,
  verifyMfaChallengeRecovery,
  adminResetMfa,
  issueFullSession,
  consumeOwnerInviteAndLogin,
  consumeStaffInviteAndLogin,
  getSchoolProfile,
  changeSchoolAccountPassword,
  type SecurityAuditAction,
} from '@myskolos/db';
import type { Pool } from 'pg';
import { ENV, CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { rejectClientDbSelectors, resolveRequestHost } from './host.js';
import { cookieSecureForEnv } from './cookie-flags.js';
import { emitSecurityEvent } from './security-events.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import {
  buildMagicLinkEmail,
  buildPasswordResetEmail,
  dispatchTransactionalEmail,
} from './email-dispatch.js';
import {
  auditAndAlertSchoolSecurity,
  requestClientIp,
  runSchoolAuthEndpoint,
} from './auth-security-helpers.js';

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(ENV) private readonly env: AppEnv,
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
    @Inject(SCHOOL_SESSION) private readonly sessions: SchoolSessionService,
  ) {}

  private async tenantFromReq(req: Request, forwardedHost?: string) {
    const host = resolveRequestHost(req, forwardedHost, {
      trustedHostSuffix: this.env.TRUSTED_HOST_SUFFIX,
    });
    return this.registry.resolveActiveByHost(host);
  }

  private cookieSecure(): boolean {
    return cookieSecureForEnv({
      nodeEnv: this.env.NODE_ENV,
      appPublicUrl: this.env.APP_PUBLIC_URL,
    });
  }

  private setSessionCookie(res: Response, token: string, expiresAt: Date): void {
    res.cookie(this.env.SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      secure: this.cookieSecure(),
      sameSite: 'lax',
      path: '/',
      expires: expiresAt,
    });
  }

  private clearSessionCookie(res: Response): void {
    res.clearCookie(this.env.SESSION_COOKIE_NAME, { path: '/' });
  }

  private setChallengeCookie(res: Response, token: string, expiresAt: Date): void {
    res.cookie(this.env.MFA_CHALLENGE_COOKIE_NAME, token, {
      httpOnly: true,
      secure: this.cookieSecure(),
      sameSite: 'lax',
      path: '/',
      expires: expiresAt,
    });
  }

  private clearChallengeCookie(res: Response): void {
    res.clearCookie(this.env.MFA_CHALLENGE_COOKIE_NAME, { path: '/' });
  }

  private challengeTokenFrom(req: Request): string | undefined {
    const v = req.cookies?.[this.env.MFA_CHALLENGE_COOKIE_NAME];
    return typeof v === 'string' && v.length > 0 ? v : undefined;
  }

  private clientIp(req: Request): string {
    return requestClientIp(req, this.env);
  }

  private async issueAuthenticatedSchoolSession(
    res: Response,
    tenant: Awaited<ReturnType<AuthController['tenantFromReq']>>,
    session: { token: string; expiresAt: Date; sessionId: string; accountId: string },
    audit: { action: SecurityAuditAction; summary: string },
  ) {
    this.setSessionCookie(res, session.token, session.expiresAt);
    const account = await this.connections.withTenantClient(tenant, (client) =>
      getAccountSummary(client, session.accountId),
    );
    await auditAndAlertSchoolSecurity({
      controlPool: this.controlPool,
      connections: this.connections,
      tenant,
      action: audit.action,
      summary: audit.summary,
      actorAccountId: session.accountId,
      actorEmail: account?.email ?? null,
    });
    return {
      status: 'authenticated' as const,
      tenantId: tenant.id,
      accountId: session.accountId,
      sessionId: session.sessionId,
      displayName: account?.displayName ?? null,
      roles: account?.roles ?? [],
      mfaEnabled: account?.mfaEnabled ?? false,
    };
  }

  @Get('csrf')
  @HttpCode(200)
  csrf(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const generate = (req as Request & { csrfToken?: () => string }).csrfToken;
    if (typeof generate !== 'function') {
      throw new ForbiddenException({ code: 'CSRF_UNAVAILABLE' });
    }
    const token = generate();
    res.setHeader('Cache-Control', 'no-store');
    return { csrfToken: token };
  }

  @Post('login')
  @HttpCode(404)
  loginRetired(): never {
    throw new NotFoundException({ code: 'AUTH_LOGIN_RETIRED' });
  }

  @Post('session')
  @HttpCode(200)
  async establishSession(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectClientDbSelectors(body);
    try {
      const tenant = await this.tenantFromReq(req, forwardedHost);
      this.clearChallengeCookie(res);
      const outcome = await runSchoolAuthEndpoint(this.connections, this.controlPool, tenant, {
        clientIp: this.clientIp(req),
        endpoint: 'session',
        run: () =>
          this.connections.withTenantClient(tenant, (client) =>
            loginSchoolAccount(client, {
              email: String(body.email ?? ''),
              password: String(body.password ?? ''),
              idleMinutes: this.env.SESSION_IDLE_TIMEOUT_MINUTES,
              absoluteHours: this.env.SESSION_ABSOLUTE_TIMEOUT_HOURS,
              createMfaChallenge: (accountId) => createMfaChallenge(client, accountId),
            }),
          ),
      });

      if (outcome.kind === 'enrollment_required') {
        this.setSessionCookie(res, outcome.session.token, outcome.session.expiresAt);
        const account = await this.connections.withTenantClient(tenant, (client) =>
          getAccountSummary(client, outcome.session.accountId),
        );
        return {
          status: 'enrollment_required',
          tenantId: tenant.id,
          accountId: outcome.session.accountId,
          sessionId: outcome.session.sessionId,
          displayName: account?.displayName ?? null,
          roles: account?.roles ?? [],
          mfaEnabled: false,
        };
      }

      if (outcome.kind === 'mfa_required') {
        this.clearSessionCookie(res);
        this.setChallengeCookie(res, outcome.challengeToken, outcome.challengeExpiresAt);
        return {
          status: 'mfa_required',
          tenantId: tenant.id,
          accountId: outcome.accountId,
        };
      }

      if (outcome.kind === 'full') {
        return this.issueAuthenticatedSchoolSession(res, tenant, outcome.session, {
          action: 'security.login',
          summary: 'Successful school sign-in (password, pupil session)',
        });
      }

      throw new ForbiddenException({ code: 'MFA_REQUIRED' });
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('mfa/challenge')
  @HttpCode(200)
  async mfaChallengeTotp(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectClientDbSelectors(body);
    const parsed = mfaChallengeTotpSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    const challengeToken = this.challengeTokenFrom(req);
    if (!challengeToken) throw new UnauthorizedException({ code: 'MFA_CHALLENGE_REQUIRED' });
    try {
      const tenant = await this.tenantFromReq(req, forwardedHost);
      const verified = await this.connections.withTenantClient(tenant, (client) =>
        verifyMfaChallengeTotp(client, {
          challengeToken,
          code: parsed.data.code,
          encryptionKey: this.env.APP_ENCRYPTION_KEY,
        }),
      );
      const session = await this.connections.withTenantClient(tenant, (client) =>
        issueFullSession(client, {
          accountId: verified.accountId,
          idleMinutes: this.env.SESSION_IDLE_TIMEOUT_MINUTES,
          absoluteHours: this.env.SESSION_ABSOLUTE_TIMEOUT_HOURS,
        }),
      );
      this.clearChallengeCookie(res);
      this.setSessionCookie(res, session.token, session.expiresAt);
      const account = await this.connections.withTenantClient(tenant, (client) =>
        getAccountSummary(client, session.accountId),
      );
      await auditAndAlertSchoolSecurity({
        controlPool: this.controlPool,
        connections: this.connections,
        tenant,
        action: 'security.login',
        summary: 'Successful school sign-in (MFA verified)',
        actorAccountId: session.accountId,
        actorEmail: account?.email ?? null,
      });
      return {
        status: 'authenticated',
        tenantId: tenant.id,
        accountId: session.accountId,
        sessionId: session.sessionId,
        displayName: account?.displayName ?? null,
        roles: account?.roles ?? [],
        mfaEnabled: true,
      };
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('mfa/challenge/recovery')
  @HttpCode(200)
  async mfaChallengeRecovery(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectClientDbSelectors(body);
    const parsed = mfaChallengeRecoverySchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    const challengeToken = this.challengeTokenFrom(req);
    if (!challengeToken) throw new UnauthorizedException({ code: 'MFA_CHALLENGE_REQUIRED' });
    try {
      const tenant = await this.tenantFromReq(req, forwardedHost);
      const verified = await this.connections.withTenantClient(tenant, (client) =>
        verifyMfaChallengeRecovery(client, {
          challengeToken,
          recoveryCode: parsed.data.recoveryCode,
        }),
      );
      const session = await this.connections.withTenantClient(tenant, (client) =>
        issueFullSession(client, {
          accountId: verified.accountId,
          idleMinutes: this.env.SESSION_IDLE_TIMEOUT_MINUTES,
          absoluteHours: this.env.SESSION_ABSOLUTE_TIMEOUT_HOURS,
        }),
      );
      this.clearChallengeCookie(res);
      this.setSessionCookie(res, session.token, session.expiresAt);
      const account = await this.connections.withTenantClient(tenant, (client) =>
        getAccountSummary(client, session.accountId),
      );
      await auditAndAlertSchoolSecurity({
        controlPool: this.controlPool,
        connections: this.connections,
        tenant,
        action: 'security.login',
        summary: 'Successful school sign-in (recovery code)',
        actorAccountId: session.accountId,
        actorEmail: account?.email ?? null,
      });
      return {
        status: 'authenticated',
        tenantId: tenant.id,
        accountId: session.accountId,
        sessionId: session.sessionId,
        displayName: account?.displayName ?? null,
        roles: account?.roles ?? [],
        mfaEnabled: true,
      };
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('mfa/enroll/start')
  @HttpCode(200)
  async mfaEnrollStart(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    try {
      const principal = await this.sessions.requireAnySchoolSession(req, forwardedHost);
      if (principal.mfaEnabled) {
        throw new ForbiddenException({ code: 'MFA_ALREADY_ENABLED' });
      }
      const tenant = await this.tenantFromReq(req, forwardedHost);
      const started = await this.connections.withTenantClient(tenant, (client) =>
        startMfaEnrollment(client, {
          accountId: principal.accountId,
          encryptionKey: this.env.APP_ENCRYPTION_KEY,
          accountLabel: `${principal.email} (${tenant.primaryHost})`,
        }),
      );
      return {
        otpauthUri: started.otpauthUri,
        secretBase32: started.secretBase32,
        pendingExpiresAt: started.pendingExpiresAt.toISOString(),
      };
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('mfa/enroll/confirm')
  @HttpCode(200)
  async mfaEnrollConfirm(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectClientDbSelectors(body);
    const parsed = mfaEnrollConfirmSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    try {
      const principal = await this.sessions.requireAnySchoolSession(req, forwardedHost);
      if (principal.mfaEnabled) {
        throw new ForbiddenException({ code: 'MFA_ALREADY_ENABLED' });
      }
      const tenant = await this.tenantFromReq(req, forwardedHost);
      const confirmed = await this.connections.withTenantClient(tenant, (client) =>
        confirmMfaEnrollment(client, {
          accountId: principal.accountId,
          code: parsed.data.code,
          encryptionKey: this.env.APP_ENCRYPTION_KEY,
        }),
      );
      // Sessions revoked on confirm — clear cookie; user must sign in with MFA.
      this.clearSessionCookie(res);
      this.clearChallengeCookie(res);
      return {
        status: 'mfa_enabled',
        recoveryCodes: confirmed.recoveryCodes,
      };
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('mfa/admin/reset')
  @HttpCode(204)
  async mfaAdminReset(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectClientDbSelectors(body);
    const parsed = mfaAdminResetSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    try {
      const principal = await this.sessions.requirePrincipal(req, forwardedHost);
      this.sessions.requireRole(principal, 'school_admin');
      const tenant = await this.tenantFromReq(req, forwardedHost);
      await this.connections.withTenantClient(tenant, (client) =>
        adminResetMfa(client, {
          actorAccountId: principal.accountId,
          targetAccountId: parsed.data.accountId,
          actorIsSchoolAdmin: principal.roles.includes('school_admin'),
        }),
      );
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const token = req.cookies?.[this.env.SESSION_COOKIE_NAME] as string | undefined;
    let actorAccountId: string | null = null;
    let actorEmail: string | null = null;
    if (token) {
      try {
        const tenant = await this.tenantFromReq(req, forwardedHost);
        try {
          const principal = await this.sessions.optionalPrincipal(req, forwardedHost);
          if (principal) {
            actorAccountId = principal.accountId;
            actorEmail = principal.email;
          }
        } catch {
          /* optional */
        }
        await this.connections.withTenantClient(tenant, (client) => logoutSession(client, token));
        await auditAndAlertSchoolSecurity({
          controlPool: this.controlPool,
          connections: this.connections,
          tenant,
          action: 'security.logout',
          summary: 'School session ended (server-side revoke)',
          actorAccountId,
          actorEmail,
        });
      } catch {
        /* fail closed — still clear cookie */
      }
    }
    this.clearSessionCookie(res);
    this.clearChallengeCookie(res);
    res.clearCookie(this.env.CSRF_COOKIE_NAME, { path: '/' });
  }

  @Get('me')
  @HttpCode(200)
  async meGet(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    return this.me(req, forwardedHost);
  }

  /** Legacy POST /me retained for existing HTTP E2E; prefer GET. */
  @Post('me')
  @HttpCode(200)
  async mePost(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    return this.me(req, forwardedHost);
  }

  private async me(req: Request, forwardedHost?: string) {
    try {
      const principal = await this.sessions.requireAnySchoolSession(req, forwardedHost);
      const tenant = await this.registry.resolveActiveByHost(principal.tenantHost);
      let schoolName = tenant.displayName?.trim() || 'School';
      try {
        const profile = await this.connections.withTenantClient(tenant, (client) =>
          getSchoolProfile(client),
        );
        const fromProfile = profile?.displayName?.trim();
        if (fromProfile) schoolName = fromProfile;
      } catch {
        /* keep tenant display name */
      }
      return {
        tenantId: principal.tenantId,
        accountId: principal.accountId,
        sessionId: principal.sessionId,
        email: principal.email,
        displayName: principal.displayName,
        schoolName,
        roles: principal.roles,
        mfaEnabled: principal.mfaEnabled,
        authLevel: principal.authLevel,
        status:
          principal.authLevel === 'enrollment_required' ? 'enrollment_required' : 'authenticated',
      };
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('password-reset/request')
  @HttpCode(204)
  async requestReset(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    rejectClientDbSelectors(body);
    try {
      const tenant = await this.tenantFromReq(req, forwardedHost);
      const email = String(body.email ?? '');
      const created = await runSchoolAuthEndpoint(this.connections, this.controlPool, tenant, {
        clientIp: this.clientIp(req),
        endpoint: 'password_reset_request',
        run: () =>
          this.connections.withTenantClient(tenant, (client) => createPasswordResetToken(client, email)),
      });
      if (
        process.env.TEST_EXPOSE_RESET_TOKENS === '1' &&
        this.env.NODE_ENV !== 'production' &&
        created &&
        res
      ) {
        // Lab/tests only — never enable in production (docs/33 Phase 1).
        res.setHeader('x-test-reset-token', created.token);
      }
      // Dispatch only when an account existed. Always HTTP 204 to caller (non-enumerating).
      if (created) {
        const mail = buildPasswordResetEmail({
          schoolHost: tenant.primaryHost,
          token: created.token,
        });
        await dispatchTransactionalEmail(this.controlPool, {
          to: email.trim().toLowerCase(),
          subject: mail.subject,
          text: mail.text,
          purpose: 'password_reset',
        });
      }
      await auditAndAlertSchoolSecurity({
        controlPool: this.controlPool,
        connections: this.connections,
        tenant,
        action: 'security.password_reset_requested',
        summary: 'Password reset requested',
        actorAccountId: null,
        actorEmail: email.trim().toLowerCase() || null,
      });
    } catch (err) {
      if (err instanceof TenantResolutionError) throw new ForbiddenException({ code: err.code });
      this.mapAuthError(err);
    }
  }

  @Post('password-reset/confirm')
  @HttpCode(204)
  async confirmReset(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectClientDbSelectors(body);
    try {
      const tenant = await this.tenantFromReq(req, forwardedHost);
      await runSchoolAuthEndpoint(this.connections, this.controlPool, tenant, {
        clientIp: this.clientIp(req),
        endpoint: 'password_reset_confirm',
        run: () =>
          this.connections.withTenantClient(tenant, (client) =>
            consumePasswordResetToken(client, String(body.token ?? ''), String(body.newPassword ?? '')),
          ),
      });
      await auditAndAlertSchoolSecurity({
        controlPool: this.controlPool,
        connections: this.connections,
        tenant,
        action: 'security.password_reset_completed',
        summary: 'Password reset completed — all sessions revoked',
        actorAccountId: null,
      });
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('password')
  @HttpCode(204)
  async changePassword(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectClientDbSelectors(body);
    const parsed = schoolPasswordChangeSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    try {
      const principal = await this.sessions.requirePrincipal(req, forwardedHost);
      const tenant = await this.tenantFromReq(req, forwardedHost);
      await this.connections.withTenantClient(tenant, (client) =>
        changeSchoolAccountPassword(client, {
          accountId: principal.accountId,
          currentPassword: parsed.data.currentPassword,
          newPassword: parsed.data.newPassword,
        }),
      );
      this.clearSessionCookie(res);
      this.clearChallengeCookie(res);
      res.clearCookie(this.env.CSRF_COOKIE_NAME, { path: '/' });
      await auditAndAlertSchoolSecurity({
        controlPool: this.controlPool,
        connections: this.connections,
        tenant,
        action: 'security.password_changed',
        summary: 'Password changed — all devices signed out',
        actorAccountId: principal.accountId,
        actorEmail: principal.email,
      });
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('magic-link/request')
  @HttpCode(204)
  async requestMagicLink(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    rejectClientDbSelectors(body);
    try {
      const tenant = await this.tenantFromReq(req, forwardedHost);
      const email = String(body.email ?? '');
      const created = await runSchoolAuthEndpoint(this.connections, this.controlPool, tenant, {
        clientIp: this.clientIp(req),
        endpoint: 'magic_link_request',
        run: () =>
          this.connections.withTenantClient(tenant, (client) => createMagicLinkToken(client, email)),
      });
      if (
        process.env.TEST_EXPOSE_RESET_TOKENS === '1' &&
        this.env.NODE_ENV !== 'production' &&
        created &&
        res
      ) {
        // Lab/tests only — mirrors password-reset exposure; never enable in production.
        res.setHeader('x-test-magic-link-token', created.token);
      }
      if (created) {
        const mail = buildMagicLinkEmail({
          schoolHost: tenant.primaryHost,
          token: created.token,
        });
        await dispatchTransactionalEmail(this.controlPool, {
          to: email.trim().toLowerCase(),
          subject: mail.subject,
          text: mail.text,
          purpose: 'magic_link',
        });
      }
      await auditAndAlertSchoolSecurity({
        controlPool: this.controlPool,
        connections: this.connections,
        tenant,
        action: 'security.magic_link_requested',
        summary: 'Magic sign-in link requested',
        actorAccountId: null,
        actorEmail: email.trim().toLowerCase() || null,
      });
    } catch (err) {
      if (err instanceof TenantResolutionError) throw new ForbiddenException({ code: err.code });
      this.mapAuthError(err);
    }
  }

  @Post('magic-link/consume')
  @HttpCode(200)
  async consumeMagicLink(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectClientDbSelectors(body);
    try {
      const tenant = await this.tenantFromReq(req, forwardedHost);
      this.clearChallengeCookie(res);
      const outcome = await runSchoolAuthEndpoint(this.connections, this.controlPool, tenant, {
        clientIp: this.clientIp(req),
        endpoint: 'magic_link_consume',
        run: () =>
          this.connections.withTenantClient(tenant, (client) =>
            consumeMagicLinkLogin(client, {
              token: String(body.token ?? ''),
              idleMinutes: this.env.SESSION_IDLE_TIMEOUT_MINUTES,
              absoluteHours: this.env.SESSION_ABSOLUTE_TIMEOUT_HOURS,
              createMfaChallenge: (accountId) => createMfaChallenge(client, accountId),
            }),
          ),
      });

      if (outcome.kind === 'enrollment_required') {
        this.setSessionCookie(res, outcome.session.token, outcome.session.expiresAt);
        const account = await this.connections.withTenantClient(tenant, (client) =>
          getAccountSummary(client, outcome.session.accountId),
        );
        return {
          status: 'enrollment_required',
          tenantId: tenant.id,
          accountId: outcome.session.accountId,
          sessionId: outcome.session.sessionId,
          displayName: account?.displayName ?? null,
          roles: account?.roles ?? [],
          mfaEnabled: false,
        };
      }

      if (outcome.kind === 'mfa_required') {
        this.clearSessionCookie(res);
        this.setChallengeCookie(res, outcome.challengeToken, outcome.challengeExpiresAt);
        await auditAndAlertSchoolSecurity({
          controlPool: this.controlPool,
          connections: this.connections,
          tenant,
          action: 'security.magic_link_consumed',
          summary: 'Magic sign-in link consumed — MFA step required',
          actorAccountId: outcome.accountId,
        });
        return {
          status: 'mfa_required',
          tenantId: tenant.id,
          accountId: outcome.accountId,
        };
      }

      if (outcome.kind === 'full') {
        return this.issueAuthenticatedSchoolSession(res, tenant, outcome.session, {
          action: 'security.magic_link_consumed',
          summary: 'Magic sign-in link consumed — full session issued',
        });
      }

      throw new ForbiddenException({ code: 'MFA_REQUIRED' });
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  /**
   * Staff invite: set password from the one-time accept link, then auto-login.
   * Host must be the school primary host (tenant-bound).
   */
  @Post('staff-invite/consume')
  @HttpCode(200)
  async consumeStaffInvite(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    rejectClientDbSelectors(body);
    const parsed = StaffInviteConsumeSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Invalid invite payload' });
    }
    try {
      const tenant = await this.tenantFromReq(req, forwardedHost);
      const outcome = await this.connections.withTenantClient(tenant, (client) =>
        consumeStaffInviteAndLogin(client, {
          token: parsed.data.token,
          newPassword: parsed.data.newPassword,
          idleMinutes: this.env.SESSION_IDLE_TIMEOUT_MINUTES,
          absoluteHours: this.env.SESSION_ABSOLUTE_TIMEOUT_HOURS,
        }),
      );
      if (res) this.setSessionCookie(res, outcome.session.token, outcome.session.expiresAt);
      return {
        tenantId: tenant.id,
        accountId: outcome.accountId,
        authLevel: outcome.session.authLevel,
        next: '/app',
        authLevelHint: outcome.session.authLevel,
      };
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  /**
   * School-owner invite: set password from platform welcome link, then auto-login.
   * Host must be the school primary host (tenant-bound).
   */
  @Post('owner-invite/consume')
  @HttpCode(200)
  async consumeOwnerInvite(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    rejectClientDbSelectors(body);
    try {
      const tenant = await this.tenantFromReq(req, forwardedHost);
      const outcome = await this.connections.withTenantClient(tenant, (client) =>
        consumeOwnerInviteAndLogin(client, {
          token: String(body.token ?? ''),
          newPassword: String(body.newPassword ?? ''),
          idleMinutes: this.env.SESSION_IDLE_TIMEOUT_MINUTES,
          absoluteHours: this.env.SESSION_ABSOLUTE_TIMEOUT_HOURS,
        }),
      );
      if (res) this.setSessionCookie(res, outcome.session.token, outcome.session.expiresAt);
      return {
        tenantId: tenant.id,
        accountId: outcome.accountId,
        authLevel: outcome.session.authLevel,
        // Product path is school setup; MFA enrollment gate may still intercept if required.
        next: '/app/setup',
        authLevelHint: outcome.session.authLevel,
      };
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('dev/bootstrap-admin')
  @HttpCode(201)
  async bootstrap(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    if (this.env.NODE_ENV === 'production') {
      throw new ForbiddenException({ code: 'DISABLED_IN_PRODUCTION' });
    }
    rejectClientDbSelectors(body);
    const tenant = await this.tenantFromReq(req, forwardedHost);
    const account = await this.connections.withTenantClient(tenant, (client) =>
      createSchoolAccount(client, {
        email: String(body.email ?? ''),
        password: String(body.password ?? ''),
        displayName: String(body.displayName ?? 'Admin'),
      }),
    );
    return { tenantId: tenant.id, accountId: account.id, mfaEnabled: false };
  }

  private mapAuthError(err: unknown): never {
    if (err instanceof TenantResolutionError) {
      emitSecurityEvent('authz_denied', { code: err.code });
      throw new ForbiddenException({ code: err.code });
    }
    if (err instanceof TenantAccessError) {
      if (
        err.code === 'AUTH_RATE_LIMITED' ||
        err.code === 'AUTH_LOGIN_LOCKED' ||
        err.code === 'MFA_RATE_LIMITED' ||
        err.code === 'INVITE_RATE_LIMITED'
      ) {
        emitSecurityEvent('auth_rate_limited', { code: err.code });
        throw new ForbiddenException({ code: err.code });
      }
      if (
        err.code === 'ROLE_REQUIRED' ||
        err.code === 'MFA_ALREADY_ENABLED' ||
        err.code === 'MFA_RESET_SELF_DENIED' ||
        err.code === 'MFA_ENROLL_NOT_PENDING' ||
        err.code === 'MFA_ENROLL_EXPIRED'
      ) {
        emitSecurityEvent('authz_denied', { code: err.code });
        throw new ForbiddenException({ code: err.code });
      }
      if (
        err.code === 'AUTH_FAILED' ||
        err.code === 'MFA_INVALID' ||
        err.code === 'MAGIC_LINK_INVALID' ||
        err.code === 'RESET_INVALID' ||
        err.code === 'INVITE_INVALID'
      ) {
        emitSecurityEvent('auth_login_failed', { code: err.code });
      }
      if (err.code === 'PASSWORD_WEAK' || err.code === 'INVALID_EMAIL' || err.code === 'INVALID_NAME') {
        throw new BadRequestException({ code: err.code, message: err.message });
      }
      throw new UnauthorizedException({ code: err.code });
    }
    if (
      err instanceof UnauthorizedException ||
      err instanceof ForbiddenException ||
      err instanceof BadRequestException
    ) {
      throw err;
    }
    throw err;
  }
}
