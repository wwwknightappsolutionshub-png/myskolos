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
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Pool } from 'pg';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  accountHasRole,
  listStudents,
  classAssignmentSheet,
  listStudentPortalAccounts,
  loadEnrolmentBoard,
  updateStudent,
  createStudentDirect,
  linkGuardian,
  getStudentDetailBundle,
  withdrawStudent,
  graduateStudent,
  promoteStudent,
  listPromoteOptions,
  transferStudentClass,
  transferStudentOut,
  createLifeGoal,
  addHealthRecord,
  addVaccination,
  addSickbayVisit,
  addBehaviourRecord,
  proposeDiscipline,
  type StudentStatus,
} from '@myskolos/db';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { dispatchTransactionalEmail } from './email-dispatch.js';

@Controller('students')
export class StudentsController {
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

  private async requireCareWriter(
    client: Parameters<typeof accountHasRole>[0],
    accountId: string,
  ) {
    const admin = await accountHasRole(client, accountId, 'school_admin');
    const teacher = await accountHasRole(client, accountId, 'teacher');
    const bursar = await accountHasRole(client, accountId, 'bursar');
    const accounts = await accountHasRole(client, accountId, 'accounts');
    if (!admin && !teacher && !bursar && !accounts) {
      throw new TenantAccessError('ROLE_REQUIRED', 'staff write access required');
    }
  }

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get()
  async list(
    @Req() req: Request,
    @Query('q') q: string | undefined,
    @Query('status') status: StudentStatus | undefined,
    @Query('classGroupId') classGroupId: string | undefined,
    @Query('classArmId') classArmId: string | undefined,
    @Query('gradeLevelId') gradeLevelId: string | undefined,
    @Query('campusId') campusId: string | undefined,
    @Query('sort') sort: 'name' | 'admission' | 'enrolled' | undefined,
    @Query('limit') limit: string | undefined,
    @Query('offset') offset: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        listStudents(c, {
          ...(q ? { q } : {}),
          ...(status ? { status } : {}),
          ...(classGroupId ? { classGroupId } : {}),
          ...(classArmId ? { classArmId } : {}),
          ...(gradeLevelId ? { gradeLevelId } : {}),
          ...(campusId ? { campusId } : {}),
          ...(sort ? { sort } : {}),
          ...(limit ? { limit: Number(limit) } : {}),
          ...(offset ? { offset: Number(offset) } : {}),
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('class-assignment')
  async classAssignment(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const sheet = await this.connections.withTenantClient(record, (c) =>
        classAssignmentSheet(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...sheet };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('portal-accounts')
  async portalAccounts(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const accounts = await this.connections.withTenantClient(record, (c) =>
        listStudentPortalAccounts(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, accounts };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('board')
  async board(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const board = await this.connections.withTenantClient(record, (c) => loadEnrolmentBoard(c));
    return { tenantId: principal.tenantId, board };
  }

  @Get(':studentId')
  async get(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const bundle = await this.connections.withTenantClient(record, (c) =>
        getStudentDetailBundle(c, studentId, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...bundle };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':studentId/promote-options')
  async promoteOptions(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const options = await this.connections.withTenantClient(record, (c) =>
        listPromoteOptions(c, studentId),
      );
      return { tenantId: principal.tenantId, ...options };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post()
  @HttpCode(201)
  async create(
    @Req() req: Request,
    @Body()
    body: {
      academicYearId?: string;
      classGroupId?: string;
      classArmId?: string | null;
      givenName?: string;
      familyName?: string;
      preferredName?: string | null;
      dateOfBirth?: string;
      gender?: string | null;
      contactEmail?: string | null;
      addressLine?: string | null;
      customFields?: Record<string, string>;
      photoDocumentId?: string | null;
      admissionNumber?: string | null;
      guardian?: {
        givenName?: string;
        familyName?: string;
        relationship?: string;
        email?: string | null;
        phone?: string | null;
      };
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const created = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return createStudentDirect(c, principal.accountId, {
          academicYearId: String(body.academicYearId ?? ''),
          classGroupId: String(body.classGroupId ?? ''),
          ...(body.classArmId !== undefined ? { classArmId: body.classArmId } : {}),
          givenName: String(body.givenName ?? ''),
          familyName: String(body.familyName ?? ''),
          dateOfBirth: String(body.dateOfBirth ?? ''),
          ...(body.preferredName !== undefined ? { preferredName: body.preferredName } : {}),
          ...(body.gender !== undefined ? { gender: body.gender } : {}),
          ...(body.contactEmail !== undefined ? { contactEmail: body.contactEmail } : {}),
          ...(body.addressLine !== undefined ? { addressLine: body.addressLine } : {}),
          ...(body.customFields !== undefined ? { customFields: body.customFields } : {}),
          ...(body.photoDocumentId !== undefined
            ? { photoDocumentId: body.photoDocumentId }
            : {}),
          ...(body.admissionNumber ? { admissionNumber: String(body.admissionNumber) } : {}),
          guardian: {
            givenName: String(body.guardian?.givenName ?? ''),
            familyName: String(body.guardian?.familyName ?? ''),
            relationship: String(body.guardian?.relationship ?? ''),
            ...(body.guardian?.email !== undefined ? { email: body.guardian.email } : {}),
            ...(body.guardian?.phone !== undefined ? { phone: body.guardian.phone } : {}),
          },
        });
      });
      return { tenantId: principal.tenantId, ...created };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch(':studentId')
  async patch(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body()
    body: {
      givenName?: string;
      familyName?: string;
      preferredName?: string | null;
      dateOfBirth?: string;
      status?: StudentStatus;
      gender?: string | null;
      contactEmail?: string | null;
      addressLine?: string | null;
      nationality?: string | null;
      religion?: string | null;
      notes?: string | null;
      stateOfOrigin?: string | null;
      transportThisTerm?: string | null;
      libraryBooksOut?: string | null;
      hostelThisTerm?: string | null;
      feePaymentRisk?: string | null;
      customFields?: Record<string, string>;
      photoDocumentId?: string | null;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const student = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return updateStudent(c, studentId, body);
      });
      return { tenantId: principal.tenantId, student };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':studentId/withdraw')
  @HttpCode(200)
  async withdraw(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: { withdrawalOn?: string; reason?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        withdrawStudent(c, principal.accountId, studentId, {
          withdrawalOn: String(body.withdrawalOn ?? ''),
          reason: String(body.reason ?? ''),
        }),
      );
      return { tenantId: principal.tenantId, ...result, ok: true, message: 'Successfully saved' };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':studentId/graduate')
  @HttpCode(200)
  async graduate(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: { graduatedOn?: string; moreDetails?: string | null },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        graduateStudent(c, principal.accountId, studentId, {
          graduatedOn: String(body.graduatedOn ?? ''),
          ...(body.moreDetails !== undefined ? { moreDetails: body.moreDetails } : {}),
        }),
      );
      return { tenantId: principal.tenantId, ...result, ok: true, message: 'Successfully saved' };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':studentId/promote')
  @HttpCode(200)
  async promote(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body()
    body: {
      promotedOn?: string;
      newClassGroupId?: string;
      newClassTeacherStaffId?: string | null;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        promoteStudent(c, principal.accountId, studentId, {
          promotedOn: String(body.promotedOn ?? ''),
          newClassGroupId: String(body.newClassGroupId ?? ''),
          ...(body.newClassTeacherStaffId !== undefined
            ? { newClassTeacherStaffId: body.newClassTeacherStaffId }
            : {}),
        }),
      );

      let emailStatus: string = 'skipped';
      if (result.notifyEmail) {
        const dispatched = await dispatchTransactionalEmail(this.controlPool, {
          to: result.notifyEmail,
          subject: result.notifyTitle,
          text: `${result.notifyBody}\n\nOpen: ${result.notifyHref}`,
          purpose: 'student_promote_class_teacher',
        });
        emailStatus = dispatched.status;
      }

      return {
        tenantId: principal.tenantId,
        student: result.student,
        enrolment: result.enrolment,
        notifiedAccountId: result.notifiedAccountId,
        emailStatus,
        ok: true,
        message: 'Successfully saved',
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':studentId/transfer-class')
  @HttpCode(200)
  async transferClass(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: { transferredOn?: string; newClassGroupId?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        transferStudentClass(c, principal.accountId, studentId, {
          transferredOn: String(body.transferredOn ?? ''),
          newClassGroupId: String(body.newClassGroupId ?? ''),
        }),
      );
      return { tenantId: principal.tenantId, ...result, ok: true, message: 'Successfully saved' };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':studentId/transfer-out')
  @HttpCode(200)
  async transferOut(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: { transferredOn?: string; destination?: string; reason?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        transferStudentOut(c, principal.accountId, studentId, {
          transferredOn: String(body.transferredOn ?? ''),
          destination: String(body.destination ?? ''),
          reason: String(body.reason ?? ''),
        }),
      );
      return { tenantId: principal.tenantId, ...result, ok: true, message: 'Successfully saved' };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':studentId/guardians')
  @HttpCode(201)
  async addGuardian(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body()
    body: {
      givenName?: string;
      familyName?: string;
      relationship?: string;
      email?: string | null;
      phone?: string | null;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const link = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return linkGuardian(c, principal.accountId, studentId, {
          givenName: String(body.givenName ?? ''),
          familyName: String(body.familyName ?? ''),
          relationship: String(body.relationship ?? ''),
          ...(body.email !== undefined ? { email: body.email } : {}),
          ...(body.phone !== undefined ? { phone: body.phone } : {}),
        });
      });
      return { tenantId: principal.tenantId, link };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':studentId/life-goals')
  @HttpCode(201)
  async addLifeGoal(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: { title?: string; detail?: string | null; targetOn?: string | null },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const goal = await this.connections.withTenantClient(record, async (c) => {
        const bundle = await getStudentDetailBundle(c, studentId, principal.accountId);
        if (!bundle.capabilities.canWriteLifeGoals) {
          throw new TenantAccessError(
            'ROLE_REQUIRED',
            'Life goals can only be written by school admin, form teacher, linked guardian, or the student',
          );
        }
        return createLifeGoal(c, principal.accountId, studentId, {
          title: String(body.title ?? ''),
          ...(body.detail !== undefined ? { detail: body.detail } : {}),
          ...(body.targetOn !== undefined ? { targetOn: body.targetOn } : {}),
        });
      });
      return { tenantId: principal.tenantId, goal };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':studentId/health-records')
  @HttpCode(201)
  async postHealthRecord(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: { recordOn?: string; summary?: string; teacherNote?: string | null },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const recordRow = await this.connections.withTenantClient(record, async (c) => {
        await this.requireCareWriter(c, principal.accountId);
        return addHealthRecord(c, principal.accountId, studentId, {
          recordOn: String(body.recordOn ?? ''),
          summary: String(body.summary ?? ''),
          ...(body.teacherNote !== undefined ? { teacherNote: body.teacherNote } : {}),
        });
      });
      return { tenantId: principal.tenantId, record: recordRow };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':studentId/vaccinations')
  @HttpCode(201)
  async postVaccination(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: { vaccineName?: string; givenOn?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const vaccination = await this.connections.withTenantClient(record, async (c) => {
        await this.requireCareWriter(c, principal.accountId);
        return addVaccination(c, principal.accountId, studentId, {
          vaccineName: String(body.vaccineName ?? ''),
          givenOn: String(body.givenOn ?? ''),
        });
      });
      return { tenantId: principal.tenantId, vaccination };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':studentId/sickbay-visits')
  @HttpCode(201)
  async postSickbay(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: { visitedOn?: string; reason?: string; outcome?: string | null },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const visit = await this.connections.withTenantClient(record, async (c) => {
        await this.requireCareWriter(c, principal.accountId);
        return addSickbayVisit(c, principal.accountId, studentId, {
          visitedOn: String(body.visitedOn ?? ''),
          reason: String(body.reason ?? ''),
          ...(body.outcome !== undefined ? { outcome: body.outcome } : {}),
        });
      });
      return { tenantId: principal.tenantId, visit };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':studentId/behaviour-records')
  @HttpCode(201)
  async postBehaviour(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body()
    body: {
      kind?: 'commendation' | 'concern';
      body?: string;
      happenedOn?: string;
      categoryId?: string | null;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const row = await this.connections.withTenantClient(record, async (c) => {
        await this.requireCareWriter(c, principal.accountId);
        return addBehaviourRecord(c, principal.accountId, studentId, {
          kind: (body.kind ?? 'commendation') as 'commendation' | 'concern',
          body: String(body.body ?? ''),
          happenedOn: String(body.happenedOn ?? ''),
          categoryId: body.categoryId ?? null,
        });
      });
      return { tenantId: principal.tenantId, record: row };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':studentId/discipline-actions')
  @HttpCode(201)
  async postDiscipline(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body()
    body: {
      actionType?: 'warning' | 'detention' | 'suspension' | 'exclusion';
      reasonStaffOnly?: string;
      startsOn?: string | null;
      endsOn?: string | null;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const action = await this.connections.withTenantClient(record, async (c) => {
        await this.requireCareWriter(c, principal.accountId);
        return proposeDiscipline(c, principal.accountId, studentId, {
          actionType: (body.actionType ?? 'warning') as
            | 'warning'
            | 'detention'
            | 'suspension'
            | 'exclusion',
          reasonStaffOnly: String(body.reasonStaffOnly ?? ''),
          ...(body.startsOn !== undefined ? { startsOn: body.startsOn } : {}),
          ...(body.endsOn !== undefined ? { endsOn: body.endsOn } : {}),
        });
      });
      return { tenantId: principal.tenantId, action };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
