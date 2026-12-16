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
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Pool } from 'pg';
import {
  StaffCreateSchema,
  StaffInviteCreateSchema,
  StaffPatchSchema,
  StaffPayItemsReplaceSchema,
  splitStaffFullName,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  accountHasRole,
  createStaffProfile,
  getStaffProfile,
  inviteStaffMember,
  listFormTeacherAssignmentsForStaff,
  listStaffMembers,
  listStaffPayItems,
  listStaffProfiles,
  listTeacherAccounts,
  listTeachingAssignmentsForStaff,
  replaceStaffPayItems,
  STAFF_ROLE_LABELS,
  STAFF_INVITE_ROLES,
  updateStaffProfile,
  listStaffDepartments,
  listEmploymentTypes,
  listStaffGroups,
  upsertStaffDepartment,
  upsertEmploymentType,
  upsertStaffGroup,
  assignStaffCatalogue,
  getStaffSatisfactionSummary,
  submitStaffSatisfaction,
  ensureDefaultStaffSatisfactionSurvey,
} from '@myskolos/db';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { buildStaffWelcomeEmail, dispatchTransactionalEmail } from './email-dispatch.js';

@Controller('staff')
export class StaffController {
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

  private async requireAdmin(client: Parameters<typeof accountHasRole>[0], accountId: string) {
    const ok = await accountHasRole(client, accountId, 'school_admin');
    if (!ok) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  }

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get('catalogues/departments')
  async catalogueDepartments(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const departments = await this.connections.withTenantClient(record, (c) =>
        listStaffDepartments(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, departments };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('catalogues/employment-types')
  async catalogueEmploymentTypes(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const employmentTypes = await this.connections.withTenantClient(record, (c) =>
        listEmploymentTypes(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, employmentTypes };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('catalogues/departments')
  @HttpCode(201)
  async saveDepartment(
    @Req() req: Request,
    @Body() body: { id?: string; name?: string; description?: string; active?: boolean },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const department = await this.connections.withTenantClient(record, (c) =>
        upsertStaffDepartment(c, principal.accountId, {
          ...(body.id ? { id: body.id } : {}),
          name: String(body.name ?? ''),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.active !== undefined ? { active: body.active } : {}),
        }),
      );
      return { tenantId: principal.tenantId, department };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('catalogues/employment-types')
  @HttpCode(201)
  async saveEmploymentType(
    @Req() req: Request,
    @Body() body: { id?: string; code?: string; name?: string; description?: string; active?: boolean },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const employmentType = await this.connections.withTenantClient(record, (c) =>
        upsertEmploymentType(c, principal.accountId, {
          ...(body.id ? { id: body.id } : {}),
          code: String(body.code ?? ''),
          name: String(body.name ?? ''),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.active !== undefined ? { active: body.active } : {}),
        }),
      );
      return { tenantId: principal.tenantId, employmentType };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('catalogues/groups')
  @HttpCode(201)
  async saveGroup(
    @Req() req: Request,
    @Body() body: { id?: string; name?: string; description?: string; active?: boolean },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const group = await this.connections.withTenantClient(record, (c) =>
        upsertStaffGroup(c, principal.accountId, {
          ...(body.id ? { id: body.id } : {}),
          name: String(body.name ?? ''),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.active !== undefined ? { active: body.active } : {}),
        }),
      );
      return { tenantId: principal.tenantId, group };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('catalogues/assignments')
  @HttpCode(200)
  async saveAssignment(
    @Req() req: Request,
    @Body()
    body: {
      staffProfileId?: string;
      departmentId?: string | null;
      employmentTypeId?: string | null;
      groupIds?: string[];
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const assignment = await this.connections.withTenantClient(record, (c) =>
        assignStaffCatalogue(c, principal.accountId, {
          staffProfileId: String(body.staffProfileId ?? ''),
          departmentId: body.departmentId ?? null,
          employmentTypeId: body.employmentTypeId ?? null,
          groupIds: body.groupIds ?? [],
        }),
      );
      return { tenantId: principal.tenantId, assignment };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('catalogues/groups')
  async catalogueGroups(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const groups = await this.connections.withTenantClient(record, (c) =>
        listStaffGroups(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, groups };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('satisfaction/summary')
  async satisfactionSummary(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const summary = await this.connections.withTenantClient(record, async (c) => {
        await ensureDefaultStaffSatisfactionSurvey(c, principal.accountId);
        return getStaffSatisfactionSummary(c, principal.accountId);
      });
      return { tenantId: principal.tenantId, summary };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('satisfaction/responses')
  @HttpCode(201)
  async satisfactionRespond(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const payload = body as { surveyId?: string; rating?: number; comment?: string };
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        submitStaffSatisfaction(c, principal.accountId, {
          surveyId: String(payload.surveyId ?? ''),
          rating: Number(payload.rating ?? 0),
          comment: payload.comment,
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get()
  async list(
    @Req() req: Request,
    @Query('q') q?: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const payload = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        const staff = await listStaffProfiles(c, q);
        const teacherAccounts = await listTeacherAccounts(c);
        const memberFilters: { query?: string; role?: string; status?: string } = {};
        if (q) memberFilters.query = q;
        if (req.query.role) memberFilters.role = String(req.query.role);
        if (req.query.status) memberFilters.status = String(req.query.status);
        const members = await listStaffMembers(c, memberFilters);
        return {
          staff: staff.map(
            ({ bankName: _bank, accountName: _name, accountNumber: _number, accountNumberMasked: _masked, ...row }) =>
              row,
          ),
          teacherAccounts,
          members,
          inviteRoles: STAFF_INVITE_ROLES.map((id) => ({
            id,
            label: STAFF_ROLE_LABELS[id] ?? id,
          })),
        };
      });
      return { tenantId: principal.tenantId, ...payload };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('invitations')
  @HttpCode(201)
  async invite(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = StaffInviteCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid invitation' });
    }
    try {
      const names = parsed.data.fullName
        ? splitStaffFullName(parsed.data.fullName)
        : {
            givenName: parsed.data.givenName,
            familyName: parsed.data.familyName,
          };
      const invitation = await this.connections.withTenantClient(record, (c) =>
        inviteStaffMember(c, principal.accountId, {
          email: parsed.data.email,
          role: parsed.data.role,
          ...(names.givenName ? { givenName: names.givenName } : {}),
          ...(names.familyName ? { familyName: names.familyName } : {}),
          ...(parsed.data.phoneWhatsapp ? { phoneWhatsapp: parsed.data.phoneWhatsapp } : {}),
          ...(parsed.data.addressLine ? { addressLine: parsed.data.addressLine } : {}),
          ...(parsed.data.monthlySalaryNaira != null
            ? { monthlySalaryNaira: parsed.data.monthlySalaryNaira }
            : {}),
        }),
      );
      const schoolHost = forwardedHost?.trim() || record.primaryHost;
      const mail = buildStaffWelcomeEmail({
        schoolHost,
        staffName: parsed.data.fullName?.trim() || invitation.email,
        roleLabel: invitation.roleLabel,
        token: invitation.token,
      });
      const email = await dispatchTransactionalEmail(this.controlPool, {
        to: invitation.email,
        subject: mail.subject,
        text: mail.text,
        purpose: 'staff_welcome',
      });
      return {
        tenantId: principal.tenantId,
        invitation: {
          id: invitation.invitationId,
          accountId: invitation.accountId,
          staffProfileId: invitation.staffProfileId,
          email: invitation.email,
          roleId: invitation.roleId,
          roleLabel: invitation.roleLabel,
          expiresAt: invitation.expiresAt.toISOString(),
          acceptPath: invitation.acceptPath,
          acceptToken: invitation.token,
        },
        email: { status: email.status },
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post()
  async create(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = StaffCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid staff payload' });
    }
    try {
      const staff = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return createStaffProfile(c, principal.accountId, parsed.data);
      });
      return { tenantId: principal.tenantId, staff };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':staffId')
  async get(
    @Req() req: Request,
    @Param('staffId') staffId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const payload = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        const staff = await getStaffProfile(c, staffId);
        if (!staff) throw new TenantAccessError('STAFF_NOT_FOUND', 'staff not found');
        const formTeacherAssignments = await listFormTeacherAssignmentsForStaff(c, staffId);
        const teachingAssignments = await listTeachingAssignmentsForStaff(c, staffId);
        const payItems = await listStaffPayItems(c, principal.accountId, staffId);
        return { staff, formTeacherAssignments, teachingAssignments, payItems };
      });
      return { tenantId: principal.tenantId, ...payload };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch(':staffId')
  async patch(
    @Req() req: Request,
    @Body() body: unknown,
    @Param('staffId') staffId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = StaffPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid staff patch' });
    }
    try {
      const staff = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return updateStaffProfile(c, staffId, parsed.data, principal.accountId);
      });
      return { tenantId: principal.tenantId, staff };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put(':staffId/pay-items')
  async replacePayItems(
    @Req() req: Request,
    @Param('staffId') staffId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = StaffPayItemsReplaceSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid pay items' });
    }
    try {
      const payItems = await this.connections.withTenantClient(record, (c) =>
        replaceStaffPayItems(c, principal.accountId, staffId, parsed.data.items),
      );
      return { tenantId: principal.tenantId, payItems };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
