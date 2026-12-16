import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Pool } from 'pg';
import { SchoolProfilePatchSchema } from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  getSchoolProfile,
  getSetupChecklist,
  isSetupComplete,
  upsertSchoolProfile,
  accountHasRole,
  getSchoolAdminOverview,
  getTeacherDashboardContext,
  listGuardianDirectory,
  getGuardianDirectoryDetail,
  listSchoolAccountsDirectory,
  getSchoolWorkspace,
  setSchoolWorkspaceCampus,
} from '@myskolos/db';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { maybeNotifySuccessfulOnboarded } from './setup-complete-notify.js';

@Controller('school')
export class SchoolController {
  constructor(
    @Inject(SCHOOL_SESSION) private readonly sessions: SchoolSessionService,
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
  ) {}

  private async resolveTenant(req: Request, forwardedHost?: string) {
    const principal = await this.sessions.requirePrincipal(req, forwardedHost);
    const record = await this.registry.resolveActiveByHost(principal.tenantHost);
    if (record.id !== principal.tenantId) {
      throw new ForbiddenException({ code: 'TENANT_MISMATCH' });
    }
    return { principal, record };
  }

  @Get('setup')
  async setup(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.resolveTenant(req, forwardedHost);
    const data = await this.connections.withTenantClient(record, async (client) => {
      const profile = await getSchoolProfile(client);
      const checklist = await getSetupChecklist(client);
      return { profile, checklist, setupComplete: isSetupComplete(checklist) };
    });
    return {
      tenantId: principal.tenantId,
      profile: data.profile,
      checklist: data.checklist,
      setupComplete: data.setupComplete,
    };
  }

  @Get('profile')
  async getProfile(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.resolveTenant(req, forwardedHost);
    const profile = await this.connections.withTenantClient(record, (client) =>
      getSchoolProfile(client),
    );
    return { tenantId: principal.tenantId, profile };
  }

  @Patch('profile')
  @HttpCode(200)
  async patchProfile(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.resolveTenant(req, forwardedHost);
    const parsed = SchoolProfilePatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'PROFILE_INVALID', message: 'Validation failed' });
    }
    try {
      const profile = await this.connections.withTenantClient(record, async (client) => {
        const allowed = await accountHasRole(client, principal.accountId, 'school_admin');
        if (!allowed) {
          throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
        }
        const wasCompleteBefore = isSetupComplete(await getSetupChecklist(client));
        const next = await upsertSchoolProfile(client, principal.accountId, parsed.data);
        await maybeNotifySuccessfulOnboarded({
          controlPool: this.controlPool,
          tenant: record,
          client,
          wasCompleteBefore,
        });
        return next;
      });
      return { tenantId: principal.tenantId, profile };
    } catch (err) {
      if (err instanceof TenantAccessError) {
        if (err.code === 'ROLE_REQUIRED') throw new ForbiddenException({ code: err.code });
        throw new ForbiddenException({ code: err.code, message: err.message });
      }
      throw err;
    }
  }

  /** Aggregates for the school-admin home dashboard (tenant-scoped). */
  @Get('dashboard/overview')
  async overview(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.resolveTenant(req, forwardedHost);
    try {
      const overview = await this.connections.withTenantClient(record, async (client) => {
        const allowed = await accountHasRole(client, principal.accountId, 'school_admin');
        if (!allowed) {
          throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
        }
        return getSchoolAdminOverview(client);
      });
      return { tenantId: principal.tenantId, overview };
    } catch (err) {
      if (err instanceof TenantAccessError) {
        throw new ForbiddenException({ code: err.code, message: err.message });
      }
      throw err;
    }
  }

  /** Teacher assignment context (form-class visibility is assignment-driven). */
  @Get('dashboard/teacher')
  async teacherDashboard(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.resolveTenant(req, forwardedHost);
    try {
      const context = await this.connections.withTenantClient(record, async (client) => {
        const isAdmin = await accountHasRole(client, principal.accountId, 'school_admin');
        const isTeacher = await accountHasRole(client, principal.accountId, 'teacher');
        if (!isAdmin && !isTeacher) {
          throw new TenantAccessError('ROLE_REQUIRED', 'teacher or school_admin required');
        }
        return getTeacherDashboardContext(client, principal.accountId);
      });
      return { tenantId: principal.tenantId, context };
    } catch (err) {
      if (err instanceof TenantAccessError) {
        throw new ForbiddenException({ code: err.code, message: err.message });
      }
      throw err;
    }
  }

  /** Guardian directory for school admins (links remain on student records). */
  @Get('guardians')
  async guardians(
    @Req() req: Request,
    @Query('q') q: string | undefined,
    @Query('limit') limitRaw: string | undefined,
    @Query('offset') offsetRaw: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.resolveTenant(req, forwardedHost);
    const limit = Number.parseInt(String(limitRaw ?? '25'), 10);
    const offset = Number.parseInt(String(offsetRaw ?? '0'), 10);
    try {
      const page = await this.connections.withTenantClient(record, async (client) => {
        const allowed = await accountHasRole(client, principal.accountId, 'school_admin');
        if (!allowed) {
          throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
        }
        return listGuardianDirectory(client, {
          q,
          limit: Number.isFinite(limit) ? limit : 25,
          offset: Number.isFinite(offset) ? offset : 0,
        });
      });
      return { tenantId: principal.tenantId, guardians: page.rows, total: page.total };
    } catch (err) {
      if (err instanceof TenantAccessError) {
        throw new ForbiddenException({ code: err.code, message: err.message });
      }
      throw err;
    }
  }

  @Get('guardians/:guardianId')
  async guardianDetail(
    @Req() req: Request,
    @Param('guardianId') guardianId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.resolveTenant(req, forwardedHost);
    try {
      const guardian = await this.connections.withTenantClient(record, async (client) => {
        const allowed = await accountHasRole(client, principal.accountId, 'school_admin');
        if (!allowed) {
          throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
        }
        return getGuardianDirectoryDetail(client, guardianId);
      });
      return { tenantId: principal.tenantId, guardian };
    } catch (err) {
      if (err instanceof TenantAccessError) {
        throw new ForbiddenException({ code: err.code, message: err.message });
      }
      throw err;
    }
  }

  @Get('workspace')
  async workspace(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.resolveTenant(req, forwardedHost);
    const view = await this.connections.withTenantClient(record, async (client) => {
      const profile = await getSchoolProfile(client);
      const schoolName = profile?.displayName?.trim() || record.displayName || 'School';
      return getSchoolWorkspace(client, principal.accountId, schoolName);
    });
    return { tenantId: principal.tenantId, workspace: view };
  }

  @Patch('workspace/campus')
  @HttpCode(200)
  async workspaceCampus(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.resolveTenant(req, forwardedHost);
    const campusId = (body as { campusId?: string | null }).campusId ?? null;
    try {
      const workspace = await this.connections.withTenantClient(record, (client) =>
        setSchoolWorkspaceCampus(client, principal.accountId, campusId),
      );
      return { tenantId: principal.tenantId, workspace };
    } catch (err) {
      if (err instanceof TenantAccessError) {
        throw new ForbiddenException({ code: err.code, message: err.message });
      }
      throw err;
    }
  }

  /** School-local account directory (admin only; not a new identity realm). */
  @Get('accounts')
  async accounts(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.resolveTenant(req, forwardedHost);
    try {
      const accounts = await this.connections.withTenantClient(record, (client) =>
        listSchoolAccountsDirectory(client, principal.accountId),
      );
      return { tenantId: principal.tenantId, accounts, total: accounts.length };
    } catch (err) {
      if (err instanceof TenantAccessError) {
        throw new ForbiddenException({ code: err.code, message: err.message });
      }
      throw err;
    }
  }
}
