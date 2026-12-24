import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveTxt } from 'node:dns/promises';
import type { Request } from 'express';
import type { AppEnv } from '@myskolos/contracts';
import type { Pool } from 'pg';
import {
  TenantAccessError,
  resolveSession,
  TenantRegistry,
  TenantResolutionError,
  TenantConnectionManager,
  listPlatformAccountsDirectory,
  setPlatformAccountStatus,
  listPlatformAuditEvents,
  getPlatformAnalyticsSummary,
  transitionTenantLifecycle,
  listWorkerJobReceipts,
  listModuleCatalogue,
  listPlans,
  upsertPlan,
  listPublicDocuments,
  savePublicDocument,
  listTestimonials,
  saveTestimonial,
  listBrandAssets,
  saveBrandAsset,
  assignTenantEntitlement,
  listTenantEntitlements,
  createSubscriptionRecord,
  updateSubscriptionStatus,
  listSubscriptionRecords,
  createBackupSet,
  listBackupSets,
  assertNoClientBackupProof,
  attachBackupArtifact,
  checkBackupIntegrity,
  verifyBackupByIsolatedRestore,
  listInfrastructureSettings,
  saveInfrastructureSetting,
  verifyInfrastructureSetting,
  rollbackInfrastructureSetting,
  recordAlertTest,
  recordRestoreDrill,
  listRestoreDrills,
  RESTORE_DRILL_SCOPE_NOTE,
  createDataLifecycleRequest,
  updateDataLifecycleRequest,
  listDataLifecycleRequests,
  createPrivacyRecord,
  updatePrivacyRecord,
  listPrivacyRecords,
  upsertConfigEntry,
  listConfigEntries,
  createIncident,
  updateIncident,
  listIncidents,
  createReleaseRecord,
  listReleaseRecords,
  getOperatorPreferences,
  upsertOperatorPreferences,
  listOwnSecurityHistory,
  getPlatformReportsBundle,
  listTenantUsageRollups,
  getTenantUsageRollup,
  runTenantUsageRollupForTenant,
  runTenantUsageRollupsForAllActive,
  getPlatformSchoolUsersFleet,
  listPlatformSchoolsRegistry,
  listMarketingLeads,
  getPlatformUsageReport,
  renderPlatformUsageReportCsv,
  getPlatformLifecycleReport,
  renderPlatformLifecycleReportCsv,
  getPlatformSecurityTrends,
  renderPlatformSecurityTrendsCsv,
  getPlatformActionQueue,
  renderPlatformActionQueueCsv,
  getPlatformDpaTracker,
  setPlatformDpaFollowUp,
  renderPlatformDpaTrackerCsv,
  getPlatformMrrDashboard,
  listPlatformFeatureFlags,
  upsertPlatformFeatureFlag,
  listTenantFeatureFlagOverrides,
  setTenantFeatureFlagOverride,
  clearTenantFeatureFlagOverride,
  resolvePlatformFeatureFlag,
  assertPlatformFeatureFlag,
  listPlatformSupportTickets,
  createPlatformSupportTicket,
  getPlatformSupportTicket,
  addPlatformSupportTicketMessage,
  updatePlatformSupportTicketStatus,
  listPlatformSupportKbArticles,
  upsertPlatformSupportKbArticle,
  listPlatformSupportFaqs,
  upsertPlatformSupportFaq,
  listPlatformWebhookEndpoints,
  upsertPlatformWebhookEndpoint,
  listPlatformWebhookDeliveries,
  testPlatformWebhookEndpoint,
  PLATFORM_WEBHOOK_EVENT_TYPES,
  getPlatformImportExportJobMonitor,
  queryPlatformAdminAuditHistory,
  renderPlatformAdminAuditCsv,
  getPlatformOperationsHealth,
  listPlatformMaintenanceWindows,
  upsertPlatformMaintenanceWindow,
  getPlatformSecurityDenials,
  getPlatformApiActivityTrends,
  getPlatformPrivilegedAccessReview,
  getPlatformConfigChangeHistory,
  renderPlatformConfigHistoryCsv,
} from '@myskolos/db';
import { CONTROL_POOL, ENV, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { resolveRequestHost } from './host.js';
import { resolvePlatformSessionForRequest } from './platform-session-resolve.js';
import { runMonitoringAlertDeliveryTest } from './monitoring-alert-mail.js';
import { summarizeHostingReadiness } from './hosting-readiness.js';

/**
 * Platform Control Centre administrative APIs (control plane).
 * Full MFA platform session required. School sessions forbidden.
 */
@Controller('platform/cc')
export class PlatformCcController {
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
    const session = await resolvePlatformSessionForRequest(
      this.controlPool,
      token,
      this.env,
    );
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

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      if (err.code.endsWith('_NOT_FOUND') || err.code === 'TENANT_UNKNOWN') {
        throw new NotFoundException({ code: err.code, message: err.message });
      }
      if (
        err.code.includes('INVALID') ||
        err.code.includes('REASON') ||
        err.code === 'VALIDATION_FAILED' ||
        err.code === 'WEBHOOK_URL_INVALID' ||
        err.code === 'WEBHOOK_EVENT_INVALID' ||
        err.code === 'WEBHOOK_CODE_INVALID' ||
        err.code === 'AUDIT_RANGE_INVALID' ||
        err.code === 'MAINTENANCE_INVALID' ||
        err.code === 'PRIV_REVIEW_INVALID' ||
        err.code === 'CONFIG_SECRET_FORBIDDEN' ||
        err.code === 'DRILL_RESULT_INVALID' ||
        err.code === 'DRILL_NOTE_INVALID' ||
        err.code === 'DRILL_METRIC_INVALID'
      ) {
        throw new BadRequestException({ code: err.code, message: err.message });
      }
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  private async gate(req: Request, forwardedHost?: string) {
    await this.assertNotSchoolSession(req, forwardedHost);
    return this.requireFullPlatformSession(req);
  }

  @Get('accounts')
  async accounts(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { accounts: await listPlatformAccountsDirectory(this.controlPool) };
  }

  @Post('accounts/:accountId/status')
  @HttpCode(200)
  async accountStatus(
    @Req() req: Request,
    @Param('accountId') accountId: string,
    @Body() body: { status?: string },
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    const status = body.status === 'suspended' ? 'suspended' : body.status === 'active' ? 'active' : null;
    if (!status) throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    try {
      const account = await setPlatformAccountStatus(this.controlPool, {
        actorId: principal.accountId,
        accountId,
        status,
      });
      return { account };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('users/privileged-review')
  async privilegedReview(
    @Req() req: Request,
    @Query('actorId') actorId?: string,
    @Query('offset') offset?: string,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    try {
      const review = await getPlatformPrivilegedAccessReview(this.controlPool, {
        actorId: actorId || undefined,
        offset: offset ? Number(offset) : 0,
        limit: limit ? Number(limit) : 50,
      });
      return { review };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('audit-events')
  async auditEvents(
    @Req() req: Request,
    @Query('actionPrefix') actionPrefix?: string,
    @Query('tenantId') tenantId?: string,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    return {
      events: await listPlatformAuditEvents(this.controlPool, {
        actionPrefix: actionPrefix || undefined,
        tenantId: tenantId || undefined,
        limit: limit ? Number(limit) : 50,
      }),
    };
  }

  @Get('security/denials')
  async securityDenials(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { denials: await getPlatformSecurityDenials(this.controlPool) };
  }

  @Get('audit/history')
  async adminAuditHistory(
    @Req() req: Request,
    @Query('actionPrefix') actionPrefix?: string,
    @Query('tenantId') tenantId?: string,
    @Query('actorId') actorId?: string,
    @Query('outcome') outcome?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('offset') offset?: string,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    try {
      const history = await queryPlatformAdminAuditHistory(this.controlPool, {
        actionPrefix: actionPrefix || undefined,
        tenantId: tenantId || undefined,
        actorId: actorId || undefined,
        outcome: outcome || undefined,
        from: from || undefined,
        to: to || undefined,
        offset: offset ? Number(offset) : 0,
        limit: limit ? Number(limit) : 50,
      });
      return { history };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('audit/history.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="platform-admin-audit.csv"')
  async adminAuditHistoryCsv(
    @Req() req: Request,
    @Query('actionPrefix') actionPrefix?: string,
    @Query('tenantId') tenantId?: string,
    @Query('actorId') actorId?: string,
    @Query('outcome') outcome?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    try {
      const history = await queryPlatformAdminAuditHistory(this.controlPool, {
        actionPrefix: actionPrefix || undefined,
        tenantId: tenantId || undefined,
        actorId: actorId || undefined,
        outcome: outcome || undefined,
        from: from || undefined,
        to: to || undefined,
        offset: 0,
        limit: limit ? Number(limit) : 200,
      });
      return renderPlatformAdminAuditCsv(history);
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('analytics/api-activity')
  async analyticsApiActivity(
    @Req() req: Request,
    @Query('days') days?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    const trends = await getPlatformApiActivityTrends(this.controlPool, {
      days: days ? Number(days) : 7,
    });
    return { trends };
  }

  @Get('overview/action-queue')
  async actionQueue(
    @Req() req: Request,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    return {
      queue: await getPlatformActionQueue(this.controlPool, {
        limit: limit ? Number(limit) : undefined,
      }),
    };
  }

  @Get('overview/action-queue.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="platform-action-queue.csv"')
  async actionQueueCsv(
    @Req() req: Request,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    const queue = await getPlatformActionQueue(this.controlPool, {
      limit: limit ? Number(limit) : undefined,
    });
    return renderPlatformActionQueueCsv(queue);
  }

  @Get('analytics/summary')
  async analytics(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { summary: await getPlatformAnalyticsSummary(this.controlPool) };
  }

  @Get('reports/bundle')
  async reports(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { report: await getPlatformReportsBundle(this.controlPool) };
  }

  @Get('reports/usage')
  async reportsUsage(
    @Req() req: Request,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    try {
      await assertPlatformFeatureFlag(this.controlPool, { code: 'platform_usage_rollups' });
    } catch (err) {
      this.mapErr(err);
    }
    return {
      report: await getPlatformUsageReport(this.controlPool, {
        q: q || undefined,
        limit: limit ? Number(limit) : undefined,
      }),
    };
  }

  @Get('reports/usage.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="platform-usage-aggregates.csv"')
  async reportsUsageCsv(
    @Req() req: Request,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    try {
      await assertPlatformFeatureFlag(this.controlPool, { code: 'platform_usage_rollups' });
    } catch (err) {
      this.mapErr(err);
    }
    const report = await getPlatformUsageReport(this.controlPool, {
      q: q || undefined,
      limit: limit ? Number(limit) : undefined,
    });
    return renderPlatformUsageReportCsv(report);
  }

  @Get('reports/lifecycle')
  async reportsLifecycle(
    @Req() req: Request,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    return {
      report: await getPlatformLifecycleReport(this.controlPool, {
        q: q || undefined,
        limit: limit ? Number(limit) : undefined,
      }),
    };
  }

  @Get('reports/lifecycle.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="platform-lifecycle-registry.csv"')
  async reportsLifecycleCsv(
    @Req() req: Request,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    const report = await getPlatformLifecycleReport(this.controlPool, {
      q: q || undefined,
      limit: limit ? Number(limit) : undefined,
    });
    return renderPlatformLifecycleReportCsv(report);
  }

  @Get('reports/security-trends')
  async reportsSecurityTrends(
    @Req() req: Request,
    @Query('days') days?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    return {
      trends: await getPlatformSecurityTrends(this.controlPool, {
        days: days ? Number(days) : 7,
      }),
    };
  }

  @Get('reports/security-trends.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="platform-security-trends.csv"')
  async reportsSecurityTrendsCsv(
    @Req() req: Request,
    @Query('days') days?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    const trends = await getPlatformSecurityTrends(this.controlPool, {
      days: days ? Number(days) : 7,
    });
    return renderPlatformSecurityTrendsCsv(trends);
  }

  @Post('tenants/:tenantId/lifecycle')
  @HttpCode(200)
  async lifecycle(
    @Req() req: Request,
    @Param('tenantId') tenantId: string,
    @Body() body: { toState?: string; reason?: string },
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      const tenant = await transitionTenantLifecycle(this.controlPool, {
        actorId: principal.accountId,
        tenantId,
        toState: String(body.toState ?? ''),
        reason: String(body.reason ?? ''),
      });
      return { tenant };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('marketing/leads')
  async marketingLeads(
    @Req() req: Request,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    return listMarketingLeads(this.controlPool, {
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get('schools/registry')
  async schoolsRegistry(
    @Req() req: Request,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    try {
      await assertPlatformFeatureFlag(this.controlPool, { code: 'platform_usage_rollups' });
    } catch (err) {
      this.mapErr(err);
    }
    return await listPlatformSchoolsRegistry(this.controlPool, {
      q: q || undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('users/fleet')
  async schoolUsersFleet(
    @Req() req: Request,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    try {
      await assertPlatformFeatureFlag(this.controlPool, { code: 'platform_usage_rollups' });
    } catch (err) {
      this.mapErr(err);
    }
    return await getPlatformSchoolUsersFleet(this.controlPool, {
      q: q || undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('tenants/usage')
  async tenantUsageList(
    @Req() req: Request,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    try {
      await assertPlatformFeatureFlag(this.controlPool, { code: 'platform_usage_rollups' });
    } catch (err) {
      this.mapErr(err);
    }
    return await listTenantUsageRollups(this.controlPool, {
      q: q || undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('tenants/:tenantId/usage')
  async tenantUsageOne(
    @Req() req: Request,
    @Param('tenantId') tenantId: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    const rollup = await getTenantUsageRollup(this.controlPool, tenantId);
    if (!rollup) throw new NotFoundException({ code: 'TENANT_NOT_FOUND' });
    return { rollup };
  }

  @Post('tenants/usage/refresh')
  @HttpCode(200)
  async tenantUsageRefreshAll(
    @Req() req: Request,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    return await runTenantUsageRollupsForAllActive(this.controlPool, this.connections, {
      triggeredBy: 'platform_api',
    });
  }

  @Post('tenants/:tenantId/usage/refresh')
  @HttpCode(200)
  async tenantUsageRefreshOne(
    @Req() req: Request,
    @Param('tenantId') tenantId: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    const tenant = await this.registry.getById(tenantId);
    if (!tenant) throw new NotFoundException({ code: 'TENANT_NOT_FOUND' });
    const result = await runTenantUsageRollupForTenant(
      this.controlPool,
      this.connections,
      tenant,
      { triggeredBy: 'platform_api' },
    );
    return { tenantId, ...result };
  }

  @Get('tenants/:tenantId/db-health')
  async tenantDbHealth(
    @Req() req: Request,
    @Param('tenantId') tenantId: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    const tenant = await this.registry.getById(tenantId);
    if (!tenant) throw new NotFoundException({ code: 'TENANT_NOT_FOUND' });
    try {
      await this.connections.withTenantClient(tenant, (c) => c.query('SELECT 1 AS ok'));
      return { tenantId: tenant.id, reachable: true };
    } catch {
      throw new ForbiddenException({ code: 'TENANT_DB_UNREACHABLE', tenantId: tenant.id });
    }
  }

  @Get('workers/receipts')
  async workers(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { receipts: await listWorkerJobReceipts(this.controlPool) };
  }

  @Get('jobs/import-export')
  async importExportJobs(
    @Req() req: Request,
    @Query('tenantId') tenantId?: string,
    @Query('q') q?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    const monitor = await getPlatformImportExportJobMonitor(this.controlPool, this.connections, {
      tenantId: tenantId || undefined,
      q: q || undefined,
    });
    return { monitor };
  }

  @Get('modules')
  async modules(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { modules: await listModuleCatalogue(this.controlPool) };
  }

  @Get('plans')
  async plans(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { plans: await listPlans(this.controlPool) };
  }

  @Post('plans')
  @HttpCode(201)
  async planUpsert(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      const plan = await upsertPlan(this.controlPool, {
        actorId: principal.accountId,
        code: String(body.code ?? ''),
        name: String(body.name ?? ''),
        description: String(body.description ?? ''),
        monthlyPriceMinor: Number(body.monthlyPriceMinor ?? 0),
        annualPriceMinor: Number(body.annualPriceMinor ?? 0),
        currency: String(body.currency ?? 'NGN'),
        active: body.active !== false && body.active !== 'false',
        smsEnabled: body.smsEnabled === true || body.smsEnabled === 'true',
        whatsappEnabled: body.whatsappEnabled === true || body.whatsappEnabled === 'true',
        taxLabel: String(body.taxLabel ?? ''),
        taxRateBps: body.taxRateBps == null || body.taxRateBps === '' ? null : Number(body.taxRateBps),
        taxNote: String(body.taxNote ?? ''),
        publicationStatus:
          body.publicationStatus === 'published' || body.publicationStatus === 'archived'
            ? body.publicationStatus
            : 'draft',
        ...(typeof body.moduleCodes === 'string' || Array.isArray(body.moduleCodes)
          ? {
              moduleCodes:
                typeof body.moduleCodes === 'string'
                  ? body.moduleCodes.split(',').map((part) => part.trim()).filter(Boolean)
                  : body.moduleCodes.map(String),
            }
          : {}),
      });
      return { plan };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('public-documents')
  async publicDocuments(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { documents: await listPublicDocuments(this.controlPool, false) };
  }

  @Post('public-documents')
  @HttpCode(200)
  async publicDocumentSave(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      const document = await savePublicDocument(this.controlPool, {
        actorId: principal.accountId,
        kind: String(body.kind ?? ''),
        title: String(body.title ?? ''),
        body: String(body.body ?? ''),
        status: body.status === 'published' ? 'published' : 'draft',
        effectiveOn: body.effectiveOn ? String(body.effectiveOn) : null,
      });
      return { document };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('testimonials')
  async testimonials(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { testimonials: await listTestimonials(this.controlPool, false) };
  }

  @Post('testimonials')
  @HttpCode(201)
  async testimonialSave(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      const testimonial = await saveTestimonial(this.controlPool, {
        actorId: principal.accountId,
        ...(body.id ? { id: String(body.id) } : {}),
        quote: String(body.quote ?? ''),
        attribution: String(body.attribution ?? ''),
        roleLabel: String(body.roleLabel ?? ''),
        sortOrder: Number(body.sortOrder ?? 0),
        status: body.status === 'published' ? 'published' : 'draft',
        altText: String(body.altText ?? ''),
      });
      return { testimonial };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('brand-assets')
  async brandAssets(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { brand: await listBrandAssets(this.controlPool, false) };
  }

  @Post('brand-assets')
  @HttpCode(200)
  async brandSave(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      const asset = await saveBrandAsset(this.controlPool, {
        actorId: principal.accountId,
        slot: String(body.slot ?? ''),
        altText: String(body.altText ?? ''),
        mediaPath: String(body.mediaPath ?? ''),
        status: body.status === 'published' ? 'published' : 'draft',
      });
      return { asset };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('entitlements')
  async entitlements(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { entitlements: await listTenantEntitlements(this.controlPool) };
  }

  @Post('entitlements')
  @HttpCode(201)
  async entitlementAssign(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      const entitlement = await assignTenantEntitlement(this.controlPool, {
        actorId: principal.accountId,
        tenantId: String(body.tenantId ?? ''),
        planId: String(body.planId ?? ''),
        notes: String(body.notes ?? ''),
        seatsLimit: body.seatsLimit == null ? null : Number(body.seatsLimit),
        aiEnabled: body.aiEnabled === true || body.aiEnabled === 'true',
        aiMonthlyTokenAllowance:
          body.aiMonthlyTokenAllowance == null ? 2_000_000 : Number(body.aiMonthlyTokenAllowance),
        announcementEmailDailyCap:
          body.announcementEmailDailyCap == null ? 200 : Number(body.announcementEmailDailyCap),
      });
      return { entitlement };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('billing/mrr')
  async billingMrr(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    try {
      await assertPlatformFeatureFlag(this.controlPool, { code: 'platform_mrr_dashboard' });
    } catch (err) {
      this.mapErr(err);
    }
    return { dashboard: await getPlatformMrrDashboard(this.controlPool) };
  }

  @Get('feature-flags')
  async featureFlags(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { flags: await listPlatformFeatureFlags(this.controlPool) };
  }

  @Post('feature-flags')
  @HttpCode(200)
  async featureFlagUpsert(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      const flag = await upsertPlatformFeatureFlag(this.controlPool, {
        actorId: principal.accountId,
        code: String(body.code ?? ''),
        label: String(body.label ?? ''),
        description: String(body.description ?? ''),
        defaultEnabled: body.defaultEnabled === true || body.defaultEnabled === 'true',
        rolloutStatus:
          body.rolloutStatus === 'off' || body.rolloutStatus === 'on' || body.rolloutStatus === 'lab'
            ? body.rolloutStatus
            : 'lab',
      });
      return { flag };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('feature-flags/overrides')
  async featureFlagOverrides(
    @Req() req: Request,
    @Query('tenantId') tenantId?: string,
    @Query('flagCode') flagCode?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    return {
      overrides: await listTenantFeatureFlagOverrides(this.controlPool, {
        tenantId: tenantId || undefined,
        flagCode: flagCode || undefined,
      }),
    };
  }

  @Post('feature-flags/overrides')
  @HttpCode(200)
  async featureFlagOverrideSet(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      const override = await setTenantFeatureFlagOverride(this.controlPool, {
        actorId: principal.accountId,
        tenantId: String(body.tenantId ?? ''),
        flagCode: String(body.flagCode ?? ''),
        enabled: body.enabled === true || body.enabled === 'true',
        notes: String(body.notes ?? ''),
      });
      return { override };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('feature-flags/overrides/clear')
  @HttpCode(200)
  async featureFlagOverrideClear(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      await clearTenantFeatureFlagOverride(this.controlPool, {
        actorId: principal.accountId,
        tenantId: String(body.tenantId ?? ''),
        flagCode: String(body.flagCode ?? ''),
      });
      return { cleared: true };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('feature-flags/:code/evaluate')
  async featureFlagEvaluate(
    @Req() req: Request,
    @Param('code') code: string,
    @Query('tenantId') tenantId?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    const enabled = await resolvePlatformFeatureFlag(this.controlPool, {
      code,
      tenantId: tenantId || null,
    });
    return { code: code.trim().toLowerCase(), enabled, tenantId: tenantId || null };
  }

  @Get('support/tickets')
  async supportTicketsList(
    @Req() req: Request,
    @Query('tenantId') tenantId?: string,
    @Query('status') status?: string,
    @Query('q') q?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    const allowed = ['open', 'in_progress', 'waiting_school', 'resolved', 'closed'] as const;
    const st = allowed.find((s) => s === status);
    return {
      tickets: await listPlatformSupportTickets(this.controlPool, {
        tenantId: tenantId || undefined,
        status: st,
        q: q || undefined,
      }),
    };
  }

  @Post('support/tickets')
  @HttpCode(201)
  async supportTicketCreate(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      const ticket = await createPlatformSupportTicket(this.controlPool, {
        actorId: principal.accountId,
        actorKind: 'platform',
        tenantId: body.tenantId ? String(body.tenantId) : null,
        subject: String(body.subject ?? ''),
        body: String(body.body ?? ''),
        priority:
          body.priority === 'low' ||
          body.priority === 'high' ||
          body.priority === 'urgent' ||
          body.priority === 'normal'
            ? body.priority
            : 'normal',
        category: String(body.category ?? 'general'),
      });
      return { ticket };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('support/tickets/:id')
  async supportTicketGet(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    try {
      return {
        ticket: await getPlatformSupportTicket(this.controlPool, {
          ticketId: id,
          includeMessages: true,
        }),
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('support/tickets/:id/messages')
  @HttpCode(201)
  async supportTicketMessage(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      const message = await addPlatformSupportTicketMessage(this.controlPool, {
        actorId: principal.accountId,
        actorKind: 'platform',
        ticketId: id,
        body: String(body.body ?? ''),
      });
      return { message };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('support/tickets/:id/status')
  @HttpCode(200)
  async supportTicketStatus(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    const allowed = ['open', 'in_progress', 'waiting_school', 'resolved', 'closed'] as const;
    const status = allowed.find((s) => s === body.status);
    if (!status) throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    try {
      return {
        ticket: await updatePlatformSupportTicketStatus(this.controlPool, {
          actorId: principal.accountId,
          ticketId: id,
          status,
          assignedPlatformAccountId:
            body.assignedPlatformAccountId === null
              ? null
              : body.assignedPlatformAccountId
                ? String(body.assignedPlatformAccountId)
                : undefined,
        }),
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('support/kb')
  async supportKbList(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { articles: await listPlatformSupportKbArticles(this.controlPool) };
  }

  @Post('support/kb')
  @HttpCode(200)
  async supportKbUpsert(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    const audiences = ['operator', 'school_admin', 'guardian'] as const;
    const statuses = ['draft', 'published', 'archived'] as const;
    const audience = audiences.find((a) => a === body.audience);
    const status = statuses.find((s) => s === body.status);
    try {
      const article = await upsertPlatformSupportKbArticle(this.controlPool, {
        actorId: principal.accountId,
        id: body.id ? String(body.id) : undefined,
        slug: String(body.slug ?? ''),
        title: String(body.title ?? ''),
        body: String(body.body ?? ''),
        audience: audience ?? 'school_admin',
        status: status ?? 'draft',
        sortOrder: body.sortOrder == null ? 0 : Number(body.sortOrder),
      });
      return { article };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('support/faqs')
  async supportFaqsList(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { faqs: await listPlatformSupportFaqs(this.controlPool) };
  }

  @Post('support/faqs')
  @HttpCode(200)
  async supportFaqUpsert(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    const audiences = ['operator', 'school_admin', 'guardian'] as const;
    const statuses = ['draft', 'published', 'archived'] as const;
    const audience = audiences.find((a) => a === body.audience);
    const status = statuses.find((s) => s === body.status);
    try {
      const faq = await upsertPlatformSupportFaq(this.controlPool, {
        actorId: principal.accountId,
        id: body.id ? String(body.id) : undefined,
        question: String(body.question ?? ''),
        answer: String(body.answer ?? ''),
        audience: audience ?? 'school_admin',
        status: status ?? 'draft',
        sortOrder: body.sortOrder == null ? 0 : Number(body.sortOrder),
      });
      return { faq };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('webhooks/endpoints')
  async webhookEndpoints(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return {
      eventTypes: PLATFORM_WEBHOOK_EVENT_TYPES,
      endpoints: await listPlatformWebhookEndpoints(this.controlPool),
    };
  }

  @Post('webhooks/endpoints')
  @HttpCode(200)
  async webhookEndpointUpsert(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    const status = body.status === 'enabled' ? 'enabled' : 'disabled';
    try {
      const endpoint = await upsertPlatformWebhookEndpoint(this.controlPool, {
        actorId: principal.accountId,
        code: String(body.code ?? ''),
        label: String(body.label ?? ''),
        targetUrl: String(body.targetUrl ?? ''),
        eventTypes: body.eventTypes,
        tenantId: body.tenantId ? String(body.tenantId) : null,
        status,
        signingSecret:
          body.signingSecret === undefined ? undefined : body.signingSecret == null ? null : String(body.signingSecret),
      });
      return { endpoint };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('webhooks/deliveries')
  async webhookDeliveries(
    @Req() req: Request,
    @Query('endpointId') endpointId?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    return {
      deliveries: await listPlatformWebhookDeliveries(this.controlPool, {
        endpointId: endpointId || undefined,
      }),
    };
  }

  @Post('webhooks/endpoints/:id/test')
  @HttpCode(200)
  async webhookEndpointTest(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      const delivery = await testPlatformWebhookEndpoint(this.controlPool, {
        actorId: principal.accountId,
        endpointId: id,
        eventType: body.eventType ? String(body.eventType) : undefined,
      });
      return { delivery };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('subscriptions')
  async subscriptions(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { subscriptions: await listSubscriptionRecords(this.controlPool) };
  }

  @Post('subscriptions')
  @HttpCode(201)
  async subscriptionCreate(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      const subscription = await createSubscriptionRecord(this.controlPool, {
        actorId: principal.accountId,
        tenantId: String(body.tenantId ?? ''),
        planId: body.planId ? String(body.planId) : undefined,
        periodLabel: String(body.periodLabel ?? ''),
        amountMinor: Number(body.amountMinor ?? 0),
        currency: String(body.currency ?? 'NGN'),
        notes: String(body.notes ?? ''),
      });
      return { subscription };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('subscriptions/:id/status')
  @HttpCode(200)
  async subscriptionStatus(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: { status?: string },
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    const allowed = ['draft', 'issued', 'paid_manual', 'void', 'overdue'] as const;
    const status = allowed.find((s) => s === body.status);
    if (!status) throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    try {
      return {
        subscription: await updateSubscriptionStatus(this.controlPool, {
          actorId: principal.accountId,
          id,
          status,
        }),
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('infrastructure')
  async infrastructureList(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { settings: await listInfrastructureSettings(this.controlPool) };
  }

  @Post('infrastructure/:key')
  @HttpCode(200)
  async infrastructureSave(
    @Req() req: Request,
    @Param('key') key: string,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      const setting = await saveInfrastructureSetting(this.controlPool, {
        actorId: principal.accountId,
        key,
        publicConfig: body.publicConfig,
        secret: body.secret == null ? null : String(body.secret),
      });
      return { setting };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('infrastructure/:key/verify')
  @HttpCode(200)
  async infrastructureVerify(
    @Req() req: Request,
    @Param('key') key: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      const setting = await verifyInfrastructureSetting(this.controlPool, {
        actorId: principal.accountId,
        key,
        lookupTxt: async (name) => {
          const records = await resolveTxt(name);
          return records.map((parts) => parts.join(''));
        },
        probeUrl: async (url) => {
          const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
          return response.ok;
        },
        localPathWritable: (target) => {
          const full = resolve(target);
          return existsSync(full);
        },
      });
      return { setting };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('infrastructure/:key/rollback')
  @HttpCode(200)
  async infrastructureRollback(
    @Req() req: Request,
    @Param('key') key: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      return { setting: await rollbackInfrastructureSetting(this.controlPool, { actorId: principal.accountId, key }) };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('infrastructure/monitoring/test-delivery')
  @HttpCode(200)
  async infrastructureAlertTest(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    const principal = await this.gate(req, fwd);
    const delivery = await runMonitoringAlertDeliveryTest(this.controlPool);
    return recordAlertTest(this.controlPool, principal.accountId, delivery);
  }

  @Get('backups')
  async backups(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { backups: await listBackupSets(this.controlPool) };
  }

  @Post('backups')
  @HttpCode(201)
  async backupCreate(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      assertNoClientBackupProof(body);
      const backup = await createBackupSet(this.controlPool, {
        actorId: principal.accountId,
        scope: String(body.scope ?? 'control_plane'),
        tenantId: body.tenantId ? String(body.tenantId) : null,
        label: String(body.label ?? ''),
        takenAt: body.takenAt ? String(body.takenAt) : undefined,
        bytesEstimate: body.bytesEstimate == null ? null : Number(body.bytesEstimate),
        destinationKind: String(body.destinationKind ?? 'lab_metadata'),
        destinationRef: String(body.destinationRef ?? ''),
        notes: String(body.notes ?? ''),
      });
      return { backup };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('backups/:id/artifact')
  @HttpCode(200)
  async backupArtifact(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      assertNoClientBackupProof(body);
      const backup = await attachBackupArtifact(this.controlPool, {
        actorId: principal.accountId,
        backupId: id,
        backupRoot: this.backupRoot(),
        relativePath: String(body.relativePath ?? ''),
      });
      return { backup };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('backups/:id/integrity-check')
  @HttpCode(200)
  async backupIntegrity(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      assertNoClientBackupProof(body ?? {});
      const backup = await checkBackupIntegrity(this.controlPool, {
        actorId: principal.accountId,
        backupId: id,
        backupRoot: this.backupRoot(),
      });
      return { backup };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('backups/:id/restore-verify')
  @HttpCode(200)
  async backupRestoreVerify(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      assertNoClientBackupProof(body ?? {});
      const backup = await verifyBackupByIsolatedRestore(this.controlPool, {
        actorId: principal.accountId,
        backupId: id,
        backupRoot: this.backupRoot(),
        adminDatabaseUrl: this.env.CONTROL_DATABASE_URL,
      });
      return { backup };
    } catch (err) {
      this.mapErr(err);
    }
  }

  private backupRoot(): string {
    if (this.env.LOCAL_BACKUP_ROOT) return this.env.LOCAL_BACKUP_ROOT;
    const candidates = [
      resolve(process.cwd(), '.data', 'local-backups'),
      resolve(process.cwd(), '..', '..', '.data', 'local-backups'),
    ];
    return candidates.find((candidate) => existsSync(candidate)) ?? candidates[1]!;
  }

  @Get('hosting-readiness')
  async hostingReadiness(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return summarizeHostingReadiness(this.env);
  }

  @Get('restore-drills')
  async drills(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return {
      scopeNote: RESTORE_DRILL_SCOPE_NOTE,
      drills: await listRestoreDrills(this.controlPool),
    };
  }

  @Post('restore-drills')
  @HttpCode(201)
  async drillCreate(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      const drill = await recordRestoreDrill(this.controlPool, {
        actorId: principal.accountId,
        backupSetId: body.backupSetId ? String(body.backupSetId) : null,
        result: String(body.result ?? 'not_run'),
        rpoMinutes: body.rpoMinutes == null ? null : Number(body.rpoMinutes),
        rtoMinutes: body.rtoMinutes == null ? null : Number(body.rtoMinutes),
        notes: String(body.notes ?? ''),
      });
      return { drill };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('restore/execute')
  @HttpCode(403)
  async restoreExecute(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    throw new ForbiddenException({
      code: 'RESTORE_RESTRICTED',
      message: 'Restore execution is restricted until Contabo destination and dual-control drill workflow are approved',
    });
  }

  @Get('data-lifecycle')
  async dlrList(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { requests: await listDataLifecycleRequests(this.controlPool) };
  }

  @Post('data-lifecycle')
  @HttpCode(201)
  async dlrCreate(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    const type = body.requestType;
    if (type !== 'export' && type !== 'deletion' && type !== 'offboarding') {
      throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    }
    try {
      return {
        request: await createDataLifecycleRequest(this.controlPool, {
          actorId: principal.accountId,
          tenantId: String(body.tenantId ?? ''),
          requestType: type,
          reason: String(body.reason ?? ''),
        }),
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('data-lifecycle/:id/status')
  @HttpCode(200)
  async dlrStatus(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      return {
        request: await updateDataLifecycleRequest(this.controlPool, {
          actorId: principal.accountId,
          id,
          status: String(body.status ?? ''),
          evidenceRef: String(body.evidenceRef ?? ''),
        }),
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('privacy/dpa')
  async dpaTracker(
    @Req() req: Request,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    return {
      tracker: await getPlatformDpaTracker(this.controlPool, {
        q: q || undefined,
        limit: limit ? Number(limit) : undefined,
      }),
    };
  }

  @Get('privacy/dpa.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="platform-dpa-follow-up.csv"')
  async dpaTrackerCsv(
    @Req() req: Request,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    const tracker = await getPlatformDpaTracker(this.controlPool, {
      q: q || undefined,
      limit: limit ? Number(limit) : undefined,
    });
    return renderPlatformDpaTrackerCsv(tracker);
  }

  @Post('privacy/dpa')
  @HttpCode(200)
  async dpaFollowUp(
    @Req() req: Request,
    @Body() body: { tenantId?: string; followUp?: string; note?: string },
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      return {
        status: await setPlatformDpaFollowUp(this.controlPool, {
          actorId: principal.accountId,
          tenantId: String(body.tenantId ?? ''),
          followUp: String(body.followUp ?? ''),
          note: body.note,
        }),
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('privacy')
  async privacyList(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { records: await listPrivacyRecords(this.controlPool) };
  }

  @Post('privacy')
  @HttpCode(201)
  async privacyCreate(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      return {
        record: await createPrivacyRecord(this.controlPool, {
          actorId: principal.accountId,
          title: String(body.title ?? ''),
          recordType: String(body.recordType ?? 'open_decision'),
          status: String(body.status ?? 'open'),
          jurisdiction: String(body.jurisdiction ?? ''),
          evidenceRef: String(body.evidenceRef ?? ''),
          notes: String(body.notes ?? ''),
          ownerRole: String(body.ownerRole ?? 'owner'),
        }),
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('privacy/:id/status')
  @HttpCode(200)
  async privacyStatus(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      return {
        record: await updatePrivacyRecord(this.controlPool, {
          actorId: principal.accountId,
          id,
          status: String(body.status ?? ''),
          notes: String(body.notes ?? ''),
          evidenceRef: String(body.evidenceRef ?? ''),
        }),
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('config')
  async configList(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { entries: await listConfigEntries(this.controlPool) };
  }

  @Post('config')
  @HttpCode(200)
  async configUpsert(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      return {
        entry: await upsertConfigEntry(this.controlPool, {
          actorId: principal.accountId,
          key: String(body.key ?? ''),
          valuePublic: String(body.valuePublic ?? ''),
          description: String(body.description ?? ''),
        }),
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('config/history')
  async configHistory(
    @Req() req: Request,
    @Query('actorId') actorId?: string,
    @Query('key') key?: string,
    @Query('offset') offset?: string,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    const history = await getPlatformConfigChangeHistory(this.controlPool, {
      actorId: actorId || undefined,
      key: key || undefined,
      offset: offset ? Number(offset) : 0,
      limit: limit ? Number(limit) : 50,
    });
    return { history };
  }

  @Get('config/history.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="platform-config-history.csv"')
  async configHistoryCsv(
    @Req() req: Request,
    @Query('actorId') actorId?: string,
    @Query('key') key?: string,
    @Query('limit') limit?: string,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    await this.gate(req, fwd);
    const history = await getPlatformConfigChangeHistory(this.controlPool, {
      actorId: actorId || undefined,
      key: key || undefined,
      offset: 0,
      limit: limit ? Number(limit) : 200,
    });
    return renderPlatformConfigHistoryCsv(history);
  }

  @Get('operations/health')
  async operationsHealth(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    const health = await getPlatformOperationsHealth(this.controlPool, this.connections);
    return { health };
  }

  @Get('operations/maintenance')
  async operationsMaintenance(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { windows: await listPlatformMaintenanceWindows(this.controlPool) };
  }

  @Post('operations/maintenance')
  @HttpCode(200)
  async operationsMaintenanceUpsert(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      const window = await upsertPlatformMaintenanceWindow(this.controlPool, {
        actorId: principal.accountId,
        id: body.id ? String(body.id) : undefined,
        title: String(body.title ?? ''),
        summary: String(body.summary ?? ''),
        status:
          body.status === 'active' ||
          body.status === 'completed' ||
          body.status === 'cancelled' ||
          body.status === 'scheduled'
            ? body.status
            : 'scheduled',
        startsAt: String(body.startsAt ?? ''),
        endsAt: String(body.endsAt ?? ''),
      });
      return { window };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('incidents')
  async incidents(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { incidents: await listIncidents(this.controlPool) };
  }

  @Post('incidents')
  @HttpCode(201)
  async incidentCreate(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      return {
        incident: await createIncident(this.controlPool, {
          actorId: principal.accountId,
          title: String(body.title ?? ''),
          severity: String(body.severity ?? 'medium'),
          summary: String(body.summary ?? ''),
          ownerLabel: String(body.ownerLabel ?? ''),
        }),
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('incidents/:id/status')
  @HttpCode(200)
  async incidentStatus(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      return {
        incident: await updateIncident(this.controlPool, {
          actorId: principal.accountId,
          id,
          status: String(body.status ?? ''),
          summary: String(body.summary ?? ''),
        }),
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('releases')
  async releases(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    return { releases: await listReleaseRecords(this.controlPool) };
  }

  @Post('releases')
  @HttpCode(201)
  async releaseCreate(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    try {
      return {
        release: await createReleaseRecord(this.controlPool, {
          actorId: principal.accountId,
          versionLabel: String(body.versionLabel ?? ''),
          channel: String(body.channel ?? 'local'),
          notes: String(body.notes ?? ''),
          acceptanceRef: String(body.acceptanceRef ?? ''),
        }),
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('releases/deploy')
  @HttpCode(403)
  async deploy(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    await this.gate(req, fwd);
    throw new ForbiddenException({
      code: 'DEPLOY_RESTRICTED',
      message: 'Deploy/rollback actions remain restricted without an approved release workflow',
    });
  }

  @Get('me/preferences')
  async prefsGet(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    const principal = await this.gate(req, fwd);
    return { preferences: await getOperatorPreferences(this.controlPool, principal.accountId) };
  }

  @Post('me/preferences')
  @HttpCode(200)
  async prefsSet(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') fwd?: string,
  ) {
    const principal = await this.gate(req, fwd);
    return {
      preferences: await upsertOperatorPreferences(this.controlPool, {
        accountId: principal.accountId,
        notifyEmail: Boolean(body.notifyEmail),
        notifySecurity: Boolean(body.notifySecurity),
        notifyBilling: Boolean(body.notifyBilling),
      }),
    };
  }

  @Get('me/security-history')
  async ownHistory(@Req() req: Request, @Headers('x-forwarded-host') fwd?: string) {
    const principal = await this.gate(req, fwd);
    return { events: await listOwnSecurityHistory(this.controlPool, principal.accountId) };
  }
}
