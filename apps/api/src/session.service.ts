import { ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import type { AppEnv } from '@myskolos/contracts';
import {
  TenantConnectionManager,
  TenantRegistry,
  TenantResolutionError,
  resolveSession,
  getAccountSummary,
} from '@myskolos/db';
import { ENV, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { resolveRequestHost } from './host.js';

export type SchoolPrincipal = {
  tenantId: string;
  tenantHost: string;
  accountId: string;
  sessionId: string;
  email: string;
  displayName: string;
  roles: string[];
  mfaEnabled: boolean;
  authLevel: 'full' | 'enrollment_required';
};

export const SCHOOL_SESSION = Symbol('SCHOOL_SESSION');

@Injectable()
export class SchoolSessionService {
  constructor(
    @Inject(ENV) private readonly env: AppEnv,
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
  ) {}

  private async resolvePrincipal(req: Request, forwardedHost?: string): Promise<SchoolPrincipal> {
    const token = req.cookies?.[this.env.SESSION_COOKIE_NAME] as string | undefined;
    if (!token) throw new UnauthorizedException({ code: 'NO_SESSION' });
    try {
      const host = resolveRequestHost(req, forwardedHost, {
        trustedHostSuffix: this.env.TRUSTED_HOST_SUFFIX,
      });
      const tenant = await this.registry.resolveActiveByHost(host);
      const session = await this.connections.withTenantClient(tenant, (client) =>
        resolveSession(client, token, {
          slideIdleMinutes: this.env.SESSION_IDLE_TIMEOUT_MINUTES,
        }),
      );
      if (!session) throw new UnauthorizedException({ code: 'SESSION_INVALID' });
      const account = await this.connections.withTenantClient(tenant, (client) =>
        getAccountSummary(client, session.accountId),
      );
      if (!account) throw new UnauthorizedException({ code: 'ACCOUNT_INVALID' });
      return {
        tenantId: tenant.id,
        tenantHost: tenant.primaryHost,
        accountId: account.id,
        sessionId: session.sessionId,
        email: account.email,
        displayName: account.displayName,
        roles: account.roles,
        mfaEnabled: account.mfaEnabled,
        authLevel: session.authLevel,
      };
    } catch (err) {
      if (err instanceof UnauthorizedException || err instanceof ForbiddenException) throw err;
      if (err instanceof TenantResolutionError) {
        throw new ForbiddenException({ code: err.code });
      }
      throw err;
    }
  }

  /** Full authenticated session only — enrollment_required cannot access business APIs. */
  async requirePrincipal(req: Request, forwardedHost?: string): Promise<SchoolPrincipal> {
    const principal = await this.resolvePrincipal(req, forwardedHost);
    if (principal.authLevel !== 'full') {
      throw new ForbiddenException({ code: 'MFA_ENROLLMENT_REQUIRED' });
    }
    if (!principal.mfaEnabled) {
      throw new ForbiddenException({ code: 'MFA_ENROLLMENT_REQUIRED' });
    }
    return principal;
  }

  /** Returns a full principal when a valid school session cookie is present; otherwise null. */
  async optionalPrincipal(
    req: Request,
    forwardedHost?: string,
  ): Promise<SchoolPrincipal | null> {
    const token = req.cookies?.[this.env.SESSION_COOKIE_NAME] as string | undefined;
    if (!token) return null;
    try {
      return await this.requirePrincipal(req, forwardedHost);
    } catch {
      return null;
    }
  }

  /** Enrollment-restricted or full session (for MFA enroll + /auth/me). */
  async requireAnySchoolSession(req: Request, forwardedHost?: string): Promise<SchoolPrincipal> {
    return this.resolvePrincipal(req, forwardedHost);
  }

  requireRole(principal: SchoolPrincipal, role: string): void {
    if (!principal.roles.includes(role)) {
      throw new ForbiddenException({ code: 'ROLE_REQUIRED', role });
    }
  }
}
