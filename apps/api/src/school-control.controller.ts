import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  Query,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Request } from 'express';
import type { Pool } from 'pg';
import {
  BehaviourPointCategoryCreateSchema,
  DeletionRequestReviewSchema,
  QuietHoursPatchSchema,
  SchoolControlBvnSchema,
  SchoolControlPatchSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  accountHasRole,
  cancelStaffInvitation,
  confirmDataProtection,
  countEnrolledStudents,
  createBehaviourPointCategory,
  deleteBehaviourPointCategory,
  getActiveEntitlementForTenant,
  getOwnControlProfile,
  centreChannelStatus,
  describeTenantChannels,
  listProviderConfigs,
  listWhatsAppNumberRegistry,
  statusLabel,
  getSchoolChannelActivation,
  getSchoolControlSettings,
  setTenantWhatsAppNumber,
  getSchoolQuietHours,
  getSchoolProfile,
  isInQuietHours,
  QUIET_HOURS_POLICY,
  updateSchoolQuietHours,
  listBehaviourPointCategories,
  listGradeLevels,
  listPendingStaffInvitations,
  listSchoolAccountsDirectory,
  listStaffDirectoryForControl,
  parentConsentLetter,
  patchSchoolControlSettings,
  type SchoolControlPatch,
  previewAdmissionNumber,
  renewStaffInvitation,
  resolveDocMaxBytes,
  revealOwnBvn,
  setOwnBvn,
  setOwnStaffPhoto,
  ensureOwnStaffProfile,
  listSchoolAuditEvents,
  listSchoolRoles,
  listSchoolDeletionRequests,
  listWeeklyParentNotes,
  reviewAccountDeletionRequest,
  runWeeklyParentUpdates,
  uploadSchoolDocument,
  upsertSchoolProfile,
  getSchoolTenantBackupStatus,
  schoolPaystackUiConnected,
} from '@myskolos/db';
import { dispatchTransactionalEmail } from './email-dispatch.js';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';

@Controller('school/control-centre')
export class SchoolControlController {
  constructor(
    @Inject(SCHOOL_SESSION) private readonly sessions: SchoolSessionService,
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
  ) {}

  private async tenantFor(req: Request, forwardedHost?: string) {
    const principal = await this.sessions.requirePrincipal(req, forwardedHost);
    const record = await this.registry.resolveActiveByHost(principal.tenantHost);
    if (record.id !== principal.tenantId) {
      throw new ForbiddenException({ code: 'TENANT_MISMATCH' });
    }
    return { principal, record };
  }

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get('roles')
  async roles(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const roles = await this.connections.withTenantClient(record, (c) =>
        listSchoolRoles(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, roles };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('audit-events')
  async auditEvents(
    @Req() req: Request,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('actorAccountId') actorAccountId?: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const page = await this.connections.withTenantClient(record, (c) =>
        listSchoolAuditEvents(c, principal.accountId, {
          limit: limit ? Number(limit) : 50,
          offset: offset ? Number(offset) : 0,
          ...(actorAccountId ? { actorAccountId } : {}),
        }),
      );
      return { tenantId: principal.tenantId, ...page };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('backup-status')
  async backupStatus(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, async (c) => {
        const admin = await accountHasRole(c, principal.accountId, 'school_admin');
        if (!admin) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
      });
      const status = await getSchoolTenantBackupStatus(this.controlPool, principal.tenantId);
      return { tenantId: principal.tenantId, status, restoreAvailable: false };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('integration-status')
  async integrationStatus(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const payload = await this.connections.withTenantClient(record, async (c) => {
        const admin = await accountHasRole(c, principal.accountId, 'school_admin');
        if (!admin) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
        const school = await getSchoolChannelActivation(c);
        const view = await describeTenantChannels(this.controlPool, principal.tenantId, school);
        const paystack = await schoolPaystackUiConnected(this.controlPool, c);
        const backup = await getSchoolTenantBackupStatus(this.controlPool, principal.tenantId);
        return { channels: view.channels, paystackConnected: paystack, backup };
      });
      return { tenantId: principal.tenantId, ...payload };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('channels')
  async channels(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const school = await this.connections.withTenantClient(record, async (c) => {
        const admin = await accountHasRole(c, principal.accountId, 'school_admin');
        if (!admin) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
        return getSchoolChannelActivation(c);
      });
      const view = await describeTenantChannels(this.controlPool, principal.tenantId, school);
      const [configs, numbers] = await Promise.all([
        listProviderConfigs(this.controlPool),
        listWhatsAppNumberRegistry(this.controlPool),
      ]);
      const mine = numbers.find((row) => row.tenantId === principal.tenantId);
      for (const channel of view.channels) {
        const central = configs.find((row) => row.kind === channel.channel && row.isCentral);
        if (!central) continue;
        const status = centreChannelStatus({
          globalEnabled: central.globalEnabled,
          platformAllowsSchool: channel.platformAllowsSchool,
          schoolEnabled: channel.schoolEnabled,
          configStatus: central.configStatus,
          isSample: central.isSample,
          testMode: central.testMode,
          activationStatus: central.activationStatus,
          numberPending: channel.channel === 'whatsapp' && mine?.verification === 'pending',
        });
        channel.status = status;
        channel.statusLabel = statusLabel(status);
        channel.deliveryPermitted = status === 'connected_active';
        channel.providerApproved = status === 'connected_active';
      }
      return { tenantId: principal.tenantId, ...view };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get()
  async get(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const bundle = await this.connections.withTenantClient(record, async (c) => {
        const admin = await accountHasRole(c, principal.accountId, 'school_admin');
        if (!admin) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
        const [settings, profile, preview, enrolled, grades, staff, invitations, accounts, me, behaviourCategories] =
          await Promise.all([
            getSchoolControlSettings(c),
            getSchoolProfile(c),
            previewAdmissionNumber(c),
            countEnrolledStudents(c),
            listGradeLevels(c),
            listStaffDirectoryForControl(c),
            listPendingStaffInvitations(c),
            listSchoolAccountsDirectory(c, principal.accountId),
            getOwnControlProfile(c, principal.accountId),
            listBehaviourPointCategories(c),
          ]);
        return {
          settings,
          profile,
          preview,
          enrolled,
          grades,
          staff,
          invitations,
          accounts,
          me,
          behaviourCategories,
          parentConsentLetter: parentConsentLetter(profile?.displayName ?? record.slug),
        };
      });
      const entitlement = await getActiveEntitlementForTenant(this.controlPool, principal.tenantId);
      return {
        tenantId: principal.tenantId,
        host: record.primaryHost,
        slug: record.slug,
        ...bundle,
        plan: entitlement
          ? {
              name: entitlement.planName,
              code: entitlement.planCode,
              seatsLimit: entitlement.seatsLimit ?? 100,
              announcementEmailDailyCap: entitlement.announcementEmailDailyCap,
            }
          : {
              name: 'Free plan',
              code: 'free',
              seatsLimit: 100,
              announcementEmailDailyCap: 200,
            },
        ai: entitlement
          ? {
              enabled: entitlement.aiEnabled,
              monthlyTokenAllowance: entitlement.aiMonthlyTokenAllowance,
              usedTokens: 0,
              generations: 0,
              platformCostUsd: 0,
            }
          : {
              enabled: false,
              monthlyTokenAllowance: 2_000_000,
              usedTokens: 0,
              generations: 0,
              platformCostUsd: 0,
            },
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch()
  @HttpCode(200)
  async patch(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = SchoolControlPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'CONTROL_INVALID', message: 'Validation failed' });
    }
    try {
      const data = await this.connections.withTenantClient(record, async (c) => {
        const patch: SchoolControlPatch = {};
        for (const [k, v] of Object.entries(parsed.data)) {
          if (v !== undefined) (patch as Record<string, unknown>)[k] = v;
        }
        const schoolPatch = { ...patch } as SchoolControlPatch & { whatsappNumber?: string | null };
        delete schoolPatch.whatsappNumber;
        const settings = await patchSchoolControlSettings(c, principal.accountId, schoolPatch);
        const existing = await getSchoolProfile(c);
        let profile = existing;
        if (
          parsed.data.displayName ||
          parsed.data.motto !== undefined ||
          parsed.data.phone !== undefined ||
          parsed.data.email !== undefined ||
          parsed.data.addressLine1 !== undefined ||
          parsed.data.logoDocumentId !== undefined
        ) {
          profile = await upsertSchoolProfile(c, principal.accountId, {
            displayName: parsed.data.displayName ?? existing?.displayName ?? record.slug,
            ...(parsed.data.motto !== undefined ? { motto: parsed.data.motto } : {}),
            ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone } : {}),
            ...(parsed.data.email !== undefined ? { email: parsed.data.email } : {}),
            ...(parsed.data.addressLine1 !== undefined
              ? { addressLine1: parsed.data.addressLine1 }
              : {}),
            ...(parsed.data.logoDocumentId !== undefined
              ? { logoDocumentId: parsed.data.logoDocumentId }
              : {}),
          });
        }
        const preview = await previewAdmissionNumber(c);
        return { settings, profile, preview };
      });
      const submittedNumber = (parsed.data as { whatsappNumber?: string | null }).whatsappNumber;
      let whatsappNumber: { masked: string | null; verification: 'none' | 'pending' } | undefined;
      if (submittedNumber !== undefined) {
        whatsappNumber = await setTenantWhatsAppNumber(
          this.controlPool,
          principal.tenantId,
          submittedNumber,
        );
        await this.connections.withTenantClient(record, (c) =>
          c.query(
            `INSERT INTO school_audit_events (id, actor_account_id, action, entity_type, entity_id, summary)
             VALUES ($4, $1, 'whatsapp.number.submitted', 'tenant', $2, $3)`,
            [
              principal.accountId,
              principal.tenantId,
              whatsappNumber?.masked
                ? `WhatsApp number submitted for verification (${whatsappNumber.masked})`
                : 'WhatsApp number cleared',
              randomUUID(),
            ],
          ),
        );
      }
      return { tenantId: principal.tenantId, ...data, ...(whatsappNumber ? { whatsappNumber } : {}) };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('bvn')
  @HttpCode(200)
  async saveBvn(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = SchoolControlBvnSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'BVN_INVALID', message: 'BVN must be 11 digits' });
    }
    try {
      await this.connections.withTenantClient(record, (c) =>
        setOwnBvn(c, principal.accountId, parsed.data.bvn),
      );
      return { ok: true, hasBvn: true };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('bvn/reveal')
  @HttpCode(200)
  async revealBvn(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const data = await this.connections.withTenantClient(record, (c) =>
        revealOwnBvn(c, principal.accountId),
      );
      return data;
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('data-protection/confirm')
  @HttpCode(200)
  async confirmProtection(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const settings = await this.connections.withTenantClient(record, (c) =>
        confirmDataProtection(c, principal.accountId),
      );
      return { settings };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('behaviour-categories')
  @HttpCode(201)
  async addBehaviourCategory(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = BehaviourPointCategoryCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'CONTROL_INVALID', message: 'Invalid category' });
    }
    try {
      const category = await this.connections.withTenantClient(record, (c) =>
        createBehaviourPointCategory(c, principal.accountId, parsed.data),
      );
      return { category };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Delete('behaviour-categories/:categoryId')
  @HttpCode(200)
  async removeBehaviourCategory(
    @Req() req: Request,
    @Param('categoryId') categoryId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, (c) =>
        deleteBehaviourPointCategory(c, principal.accountId, categoryId),
      );
      return { ok: true };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('photo')
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: resolveDocMaxBytes(),
        files: 1,
        fields: 8,
        parts: 12,
        headerPairs: 40,
      },
    }),
  )
  async uploadOwnPhoto(
    @Req() req: Request,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    if (!file?.buffer?.length) {
      throw new ForbiddenException({ code: 'FILE_REQUIRED', message: 'file is required' });
    }
    try {
      const data = await this.connections.withTenantClient(record, async (c) => {
        const staff = await ensureOwnStaffProfile(c, principal.accountId);
        const document = await uploadSchoolDocument(c, principal.accountId, principal.tenantId, {
          title: 'Staff photo',
          category: 'staff',
          ownerType: 'staff',
          ownerId: staff.id,
          originalFilename: file.originalname || 'photo.jpg',
          declaredMime: file.mimetype,
          bytes: file.buffer,
        });
        const linked = await setOwnStaffPhoto(c, principal.accountId, document.id);
        return { ...linked, document };
      });
      return { tenantId: principal.tenantId, ...data };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('weekly-updates')
  async weeklyUpdates(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const data = await this.connections.withTenantClient(record, (c) =>
        listWeeklyParentNotes(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...data };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('weekly-updates/run')
  @HttpCode(200)
  async runWeeklyUpdates(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        runWeeklyParentUpdates(c, principal.accountId),
      );
      for (const mail of result.emails) {
        await dispatchTransactionalEmail(this.controlPool, {
          to: mail.to,
          subject: mail.subject,
          text: mail.text,
          purpose: 'weekly_parent_update',
        });
      }
      return {
        tenantId: principal.tenantId,
        weekStart: result.weekStart,
        weekEnd: result.weekEnd,
        created: result.created,
        skippedDuplicate: result.skippedDuplicate,
        skippedNoParent: result.skippedNoParent,
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('invitations/:invitationId/cancel')
  @HttpCode(200)
  async cancelInvite(
    @Req() req: Request,
    @Param('invitationId') invitationId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, (c) =>
        cancelStaffInvitation(c, principal.accountId, invitationId),
      );
      return { ok: true };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('invitations/:invitationId/new-link')
  @HttpCode(200)
  async newLink(
    @Req() req: Request,
    @Param('invitationId') invitationId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const link = await this.connections.withTenantClient(record, (c) =>
        renewStaffInvitation(c, principal.accountId, invitationId),
      );
      return link;
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('quiet-hours')
  async getQuietHours(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      return await this.connections.withTenantClient(record, async (c) => {
        const admin = await accountHasRole(c, principal.accountId, 'school_admin');
        if (!admin) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
        const pref = await getSchoolQuietHours(c);
        const now = new Date();
        return {
          tenantId: principal.tenantId,
          policyId: QUIET_HOURS_POLICY,
          enabled: pref.enabled,
          startsAt: pref.startsAt,
          endsAt: pref.endsAt,
          timeZone: pref.timeZone,
          updatedAt: pref.updatedAt,
          inQuietHoursNow: pref.enabled && isInQuietHours(now, pref.startsAt, pref.endsAt, pref.timeZone),
        };
      });
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('quiet-hours')
  async patchQuietHours(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = QuietHoursPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid quiet hours' });
    }
    try {
      const pref = await this.connections.withTenantClient(record, (c) =>
        updateSchoolQuietHours(c, principal.accountId, parsed.data),
      );
      return {
        tenantId: principal.tenantId,
        policyId: QUIET_HOURS_POLICY,
        enabled: pref.enabled,
        startsAt: pref.startsAt,
        endsAt: pref.endsAt,
        timeZone: pref.timeZone,
        updatedAt: pref.updatedAt,
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('deletion-requests')
  async deletionRequests(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const requests = await this.connections.withTenantClient(record, (c) =>
        listSchoolDeletionRequests(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, requests };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('deletion-requests/:requestId')
  async reviewDeletion(
    @Req() req: Request,
    @Param('requestId') requestId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = DeletionRequestReviewSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid review' });
    }
    try {
      const request = await this.connections.withTenantClient(record, (c) =>
        reviewAccountDeletionRequest(
          c,
          principal.accountId,
          requestId,
          parsed.data.decision,
          parsed.data.reviewNote,
        ),
      );
      return { tenantId: principal.tenantId, request };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
