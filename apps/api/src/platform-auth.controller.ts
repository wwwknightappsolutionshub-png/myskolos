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
  Res,
  UnauthorizedException,
  NotFoundException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { EMAIL_PATTERN, type AppEnv } from '@myskolos/contracts';
import {
  mfaAdminResetSchema,
  mfaChallengeRecoverySchema,
  mfaChallengeTotpSchema,
  mfaEnrollConfirmSchema,
} from '@myskolos/contracts';
import type { Pool } from 'pg';
import {
  TenantAccessError,
  loginPlatformAccount,
  issuePlatformFullSession,
  revokePlatformSession,
  getPlatformAccountSummary,
  createPlatformAccount,
  countPlatformAccounts,
  issuePlatformEnrollmentSession,
  startPlatformMfaEnrollment,
  confirmPlatformMfaEnrollment,
  verifyPlatformMfaChallengeTotp,
  verifyPlatformMfaChallengeRecovery,
  adminResetPlatformMfa,
  breakGlassResetPlatformMfa,
  createPlatformPasswordResetToken,
  consumePlatformPasswordResetToken,
  PASSWORD_RESET_TTL_MINUTES,
} from '@myskolos/db';
import { dispatchTransactionalEmail, buildPlatformPasswordResetEmail } from './email-dispatch.js';
import { timingSafeEqual, createHash } from 'node:crypto';
import { createLogger } from '@myskolos/observability';

import { isPlatformMfaBreakGlassAllowed } from './break-glass-policy.js';

const breakGlassLog = createLogger('platform-break-glass');
import { CONTROL_POOL, ENV } from './tenant.module.js';
import { resolvePlatformSessionForRequest } from './platform-session-resolve.js';
import { cookieSecureForEnv } from './cookie-flags.js';
import { rejectClientDbSelectors } from './host.js';
import { requestClientIp, runPlatformAuthEndpoint } from './auth-security-helpers.js';

function secretsEqual(provided: string, expected: string): boolean {
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Control-plane authentication for human platform administrators.
 * Completely separate from school `/auth/*` and school MFA cookies.
 */
@Controller('platform/auth')
export class PlatformAuthController {
  constructor(
    @Inject(ENV) private readonly env: AppEnv,
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
  ) {}

  private cookieSecure(): boolean {
    return cookieSecureForEnv({
      nodeEnv: this.env.NODE_ENV,
      appPublicUrl: this.env.APP_PUBLIC_URL,
    });
  }

  private setSessionCookie(res: Response, token: string, expiresAt: Date): void {
    res.cookie(this.env.PLATFORM_SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      secure: this.cookieSecure(),
      sameSite: 'lax',
      path: '/',
      expires: expiresAt,
    });
  }

  private clearSessionCookie(res: Response): void {
    res.clearCookie(this.env.PLATFORM_SESSION_COOKIE_NAME, { path: '/' });
  }

  private setChallengeCookie(res: Response, token: string, expiresAt: Date): void {
    res.cookie(this.env.PLATFORM_MFA_CHALLENGE_COOKIE_NAME, token, {
      httpOnly: true,
      secure: this.cookieSecure(),
      sameSite: 'lax',
      path: '/',
      expires: expiresAt,
    });
  }

  private clearChallengeCookie(res: Response): void {
    res.clearCookie(this.env.PLATFORM_MFA_CHALLENGE_COOKIE_NAME, { path: '/' });
  }

  private challengeTokenFrom(req: Request): string | undefined {
    const v = req.cookies?.[this.env.PLATFORM_MFA_CHALLENGE_COOKIE_NAME];
    return typeof v === 'string' && v.length > 0 ? v : undefined;
  }

  private sessionTokenFrom(req: Request): string | undefined {
    const v = req.cookies?.[this.env.PLATFORM_SESSION_COOKIE_NAME];
    return typeof v === 'string' && v.length > 0 ? v : undefined;
  }

  private mapAuthError(err: unknown): never {
    if (err instanceof TenantAccessError) {
      if (
        err.code === 'AUTH_FAILED' ||
        err.code === 'MFA_CHALLENGE_INVALID' ||
        err.code === 'MFA_CODE_INVALID' ||
        err.code === 'MFA_RECOVERY_INVALID' ||
        err.code === 'RESET_INVALID'
      ) {
        throw new UnauthorizedException({ code: err.code });
      }
      if (err.code === 'PASSWORD_WEAK') {
        throw new BadRequestException({ code: err.code, message: err.message });
      }
      if (
        err.code === 'AUTH_RATE_LIMITED' ||
        err.code === 'AUTH_LOGIN_LOCKED' ||
        err.code === 'MFA_RATE_LIMITED'
      ) {
        throw new ForbiddenException({ code: err.code });
      }
      throw new ForbiddenException({ code: err.code });
    }
    throw err;
  }

  private requireBootstrapSecret(provided: unknown): void {
    const expected = this.env.PLATFORM_BOOTSTRAP_SECRET;
    if (!expected || typeof provided !== 'string' || !secretsEqual(provided, expected)) {
      throw new UnauthorizedException({ code: 'PLATFORM_BOOTSTRAP_DENIED' });
    }
  }

  @Post('bootstrap')
  @HttpCode(201)
  async bootstrap(
    @Body() body: Record<string, unknown>,
    @Res({ passthrough: true }) res: Response,
  ) {
    rejectClientDbSelectors(body);
    this.requireBootstrapSecret(body.bootstrapSecret);
    const email = String(body.email ?? '');
    const password = String(body.password ?? '');
    if (!email || password.length < 12) {
      throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    }
    try {
      const existing = await countPlatformAccounts(this.controlPool);
      if (existing > 0) {
        throw new ForbiddenException({ code: 'PLATFORM_BOOTSTRAP_CLOSED' });
      }
      const account = await createPlatformAccount(this.controlPool, { email, password });
      const session = await issuePlatformEnrollmentSession(this.controlPool, {
        accountId: account.id,
        idleMinutes: this.env.SESSION_IDLE_TIMEOUT_MINUTES,
        absoluteHours: this.env.SESSION_ABSOLUTE_TIMEOUT_HOURS,
      });
      this.clearChallengeCookie(res);
      this.setSessionCookie(res, session.token, session.expiresAt);
      return {
        status: 'enrollment_required',
        accountId: account.id,
        sessionId: session.sessionId,
      };
    } catch (err) {
      if (err instanceof ForbiddenException || err instanceof UnauthorizedException) throw err;
      this.mapAuthError(err);
    }
  }

  @Post('login')
  @HttpCode(404)
  platformLoginRetired(): never {
    throw new NotFoundException({ code: 'AUTH_LOGIN_RETIRED' });
  }

  @Post('password-reset/request')
  @HttpCode(204)
  async requestPlatformPasswordReset(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Res({ passthrough: true }) res: Response,
  ) {
    rejectClientDbSelectors(body);
    const email = String(body.email ?? '').trim().toLowerCase();
    const emailPlausible =
      email.length > 0 && email.length <= 254 && EMAIL_PATTERN.test(email);
    try {
      const created = await runPlatformAuthEndpoint(this.controlPool, {
        clientIp: requestClientIp(req, this.env),
        endpoint: 'password_reset_request',
        run: () =>
          emailPlausible
            ? createPlatformPasswordResetToken(this.controlPool, email)
            : Promise.resolve(null),
      });
      if (
        process.env.TEST_EXPOSE_RESET_TOKENS === '1' &&
        this.env.NODE_ENV !== 'production' &&
        created
      ) {
        res.setHeader('x-test-reset-token', created.token);
      }
      if (created) {
        const mail = buildPlatformPasswordResetEmail({
          appPublicUrl: this.env.APP_PUBLIC_URL,
          token: created.token,
          ttlMinutes: PASSWORD_RESET_TTL_MINUTES,
        });
        await dispatchTransactionalEmail(this.controlPool, {
          to: created.emailNormalized,
          subject: mail.subject,
          text: mail.text,
          purpose: 'password_reset',
        });
      }
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('password-reset/confirm')
  @HttpCode(204)
  async confirmPlatformPasswordReset(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
  ) {
    rejectClientDbSelectors(body);
    const token = String(body.token ?? '').trim();
    const newPassword = String(body.newPassword ?? '');
    if (!token || token.length > 2048) {
      throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    }
    if (newPassword.length < 12 || newPassword.length > 1024) {
      throw new BadRequestException({ code: 'PASSWORD_WEAK', message: 'Password must be at least 12 characters' });
    }
    try {
      await runPlatformAuthEndpoint(this.controlPool, {
        clientIp: requestClientIp(req, this.env),
        endpoint: 'password_reset_confirm',
        run: () => consumePlatformPasswordResetToken(this.controlPool, token, newPassword),
      });
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('session')
  @HttpCode(200)
  async establishPlatformSession(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: Record<string, unknown>,
  ) {
    rejectClientDbSelectors(body);
    const email = String(body.email ?? '');
    const password = String(body.password ?? '');
    if (!email || !password) throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    // Legacy header must never authenticate platform humans.
    if (req.headers['x-platform-session']) {
      throw new ForbiddenException({ code: 'PLATFORM_HEADER_AUTH_DISABLED' });
    }
    try {
      const outcome = await runPlatformAuthEndpoint(this.controlPool, {
        clientIp: requestClientIp(req, this.env),
        endpoint: 'platform_login',
        run: () =>
          loginPlatformAccount(this.controlPool, {
            email,
            password,
            idleMinutes: this.env.SESSION_IDLE_TIMEOUT_MINUTES,
            absoluteHours: this.env.SESSION_ABSOLUTE_TIMEOUT_HOURS,
          }),
      });
      if (outcome.kind === 'enrollment_required') {
        this.clearChallengeCookie(res);
        this.setSessionCookie(res, outcome.session.token, outcome.session.expiresAt);
        return {
          status: 'enrollment_required',
          accountId: outcome.session.accountId,
          sessionId: outcome.session.sessionId,
        };
      }
      this.clearSessionCookie(res);
      this.setChallengeCookie(res, outcome.challengeToken, outcome.challengeExpiresAt);
      return { status: 'mfa_required', accountId: outcome.accountId };
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('mfa/challenge')
  @HttpCode(200)
  async mfaChallenge(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: Record<string, unknown>,
  ) {
    rejectClientDbSelectors(body);
    const parsed = mfaChallengeTotpSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    const challengeToken = this.challengeTokenFrom(req);
    if (!challengeToken) throw new UnauthorizedException({ code: 'MFA_CHALLENGE_REQUIRED' });
    try {
      const verified = await verifyPlatformMfaChallengeTotp(this.controlPool, {
        challengeToken,
        code: parsed.data.code,
        encryptionKey: this.env.APP_ENCRYPTION_KEY,
      });
      const session = await issuePlatformFullSession(this.controlPool, {
        accountId: verified.accountId,
        idleMinutes: this.env.SESSION_IDLE_TIMEOUT_MINUTES,
        absoluteHours: this.env.SESSION_ABSOLUTE_TIMEOUT_HOURS,
      });
      this.clearChallengeCookie(res);
      this.setSessionCookie(res, session.token, session.expiresAt);
      const account = await getPlatformAccountSummary(this.controlPool, session.accountId);
      return {
        status: 'authenticated',
        accountId: session.accountId,
        sessionId: session.sessionId,
        email: account?.email ?? null,
        mfaEnabled: true,
      };
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('mfa/challenge/recovery')
  @HttpCode(200)
  async mfaRecovery(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: Record<string, unknown>,
  ) {
    rejectClientDbSelectors(body);
    const parsed = mfaChallengeRecoverySchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    const challengeToken = this.challengeTokenFrom(req);
    if (!challengeToken) throw new UnauthorizedException({ code: 'MFA_CHALLENGE_REQUIRED' });
    try {
      const verified = await verifyPlatformMfaChallengeRecovery(this.controlPool, {
        challengeToken,
        recoveryCode: parsed.data.recoveryCode,
      });
      const session = await issuePlatformFullSession(this.controlPool, {
        accountId: verified.accountId,
        idleMinutes: this.env.SESSION_IDLE_TIMEOUT_MINUTES,
        absoluteHours: this.env.SESSION_ABSOLUTE_TIMEOUT_HOURS,
      });
      this.clearChallengeCookie(res);
      this.setSessionCookie(res, session.token, session.expiresAt);
      return {
        status: 'authenticated',
        accountId: session.accountId,
        sessionId: session.sessionId,
        mfaEnabled: true,
      };
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('mfa/enroll/start')
  @HttpCode(200)
  async enrollStart(@Req() req: Request) {
    const token = this.sessionTokenFrom(req);
    if (!token) throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    const session = await resolvePlatformSessionForRequest(this.controlPool, token, this.env);
    if (!session) throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    if (session.authLevel !== 'enrollment_required' && session.authLevel !== 'full') {
      throw new ForbiddenException({ code: 'PLATFORM_AUTH_REQUIRED' });
    }
    const account = await getPlatformAccountSummary(this.controlPool, session.accountId);
    if (!account) throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    try {
      return await startPlatformMfaEnrollment(this.controlPool, {
        accountId: session.accountId,
        encryptionKey: this.env.APP_ENCRYPTION_KEY,
        emailLabel: account.email,
      });
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('mfa/enroll/confirm')
  @HttpCode(200)
  async enrollConfirm(@Req() req: Request, @Body() body: Record<string, unknown>) {
    rejectClientDbSelectors(body);
    const parsed = mfaEnrollConfirmSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    const token = this.sessionTokenFrom(req);
    if (!token) throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    const session = await resolvePlatformSessionForRequest(this.controlPool, token, this.env);
    if (!session) throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    try {
      const result = await confirmPlatformMfaEnrollment(this.controlPool, {
        accountId: session.accountId,
        code: parsed.data.code,
        encryptionKey: this.env.APP_ENCRYPTION_KEY,
      });
      return { status: 'mfa_enabled', recoveryCodes: result.recoveryCodes };
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('mfa/admin/reset')
  @HttpCode(200)
  async adminReset(@Req() req: Request, @Body() body: Record<string, unknown>) {
    rejectClientDbSelectors(body);
    const parsed = mfaAdminResetSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    const principal = await this.requireFullPlatformPrincipal(req);
    try {
      await adminResetPlatformMfa(this.controlPool, {
        actorAccountId: principal.accountId,
        targetAccountId: parsed.data.accountId,
      });
      return { status: 'reset' };
    } catch (err) {
      this.mapAuthError(err);
    }
  }

  @Post('mfa/break-glass-reset')
  @HttpCode(200)
  async breakGlassReset(@Body() body: Record<string, unknown>) {
    rejectClientDbSelectors(body);
    const allow = isPlatformMfaBreakGlassAllowed(this.env);
    if (!allow) {
      breakGlassLog.warn(
        { event: 'BREAK_GLASS_DENIED', reason: 'flag_disabled', nodeEnv: this.env.NODE_ENV },
        'platform_mfa_break_glass_denied',
      );
      throw new ForbiddenException({ code: 'BREAK_GLASS_DISABLED' });
    }
    this.requireBootstrapSecret(body.bootstrapSecret);
    const email = String(body.email ?? '');
    const reason = String(body.reason ?? '');
    if (!email || reason.length < 8) {
      throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    }
    try {
      const result = await breakGlassResetPlatformMfa(this.controlPool, {
        targetEmail: email,
        reason,
      });
      // Audited in DB; also emit high-severity ops signal (no secrets / no TOTP material).
      breakGlassLog.warn(
        {
          event: 'BREAK_GLASS_USED',
          accountId: result.accountId,
          reasonLen: reason.length,
          nodeEnv: this.env.NODE_ENV,
        },
        'platform_mfa_break_glass_used',
      );
      return { status: 'reset', accountId: result.accountId };
    } catch (err) {
      breakGlassLog.warn(
        { event: 'BREAK_GLASS_FAILED', err: String(err) },
        'platform_mfa_break_glass_failed',
      );
      this.mapAuthError(err);
    }
  }

  @Get('me')
  @HttpCode(200)
  async me(@Req() req: Request) {
    const token = this.sessionTokenFrom(req);
    if (!token) throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    const session = await resolvePlatformSessionForRequest(this.controlPool, token, this.env);
    if (!session) throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    const account = await getPlatformAccountSummary(this.controlPool, session.accountId);
    return {
      accountId: session.accountId,
      sessionId: session.sessionId,
      authLevel: session.authLevel,
      email: account?.email ?? null,
      mfaEnabled: account?.mfaEnabled ?? false,
      status: session.authLevel === 'enrollment_required' ? 'enrollment_required' : 'authenticated',
      roleLabel: 'Platform owner (Super admin)' as const,
    };
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = this.sessionTokenFrom(req);
    if (token) await revokePlatformSession(this.controlPool, token);
    this.clearSessionCookie(res);
    this.clearChallengeCookie(res);
  }

  private async requireFullPlatformPrincipal(req: Request) {
    if (req.headers['x-platform-session']) {
      throw new ForbiddenException({ code: 'PLATFORM_HEADER_AUTH_DISABLED' });
    }
    const token = this.sessionTokenFrom(req);
    if (!token) throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    const session = await resolvePlatformSessionForRequest(this.controlPool, token, this.env);
    if (!session || session.authLevel !== 'full') {
      throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    }
    return session;
  }
}
