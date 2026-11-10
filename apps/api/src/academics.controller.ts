import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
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
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  accountHasRole,
  listAcademicYears,
  createAcademicYearRecord,
  updateAcademicYear,
  deleteAcademicYear,
  reconcileCurrentCalendarByDate,
  listGradeLevels,
  createGradeLevel,
  updateGradeLevel,
  deleteGradeLevel,
  ensureDefaultGradeLevels,
  ensureDefaultClassesAndArms,
  listClassGroups,
  createClassGroup,
  deleteClassGroup,
  listAcademicTerms,
  getAcademicTerm,
  createAcademicTerm,
  updateAcademicTerm,
  deleteAcademicTerm,
  listSubjects,
  createSubject,
  updateSubject,
  ensureDefaultSubjects,
  listClassSubjectOfferings,
  createClassSubjectOffering,
  deleteClassSubjectOffering,
  ensureDefaultGradingScheme,
  saveCurrentGradingScheme,
  ensureDefaultGradeBoundarySet,
  saveCurrentGradeBoundarySet,
  getSetupChecklist,
  isSetupComplete,
  type AcademicYearStatus,
  type EducationStage,
  type TermStatus,
} from '@myskolos/db';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { maybeNotifySuccessfulOnboarded } from './setup-complete-notify.js';

@Controller('school')
export class AcademicsController {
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
      if (err.code.endsWith('_NOT_FOUND')) {
        throw new NotFoundException({ code: err.code, message: err.message });
      }
      if (
        err.code.endsWith('_DUPLICATE') ||
        err.code.endsWith('_IN_USE') ||
        err.code.endsWith('_INVALID') ||
        err.code.endsWith('_TRANSITION') ||
        err.code === 'TERM_OUTSIDE_YEAR' ||
        err.code === 'TERM_YEAR_CLOSED' ||
        err.code === 'TERM_OVERLAP' ||
        err.code.startsWith('GRADING_')
      ) {
        if (err.code.endsWith('_IN_USE') || err.code.endsWith('_DUPLICATE')) {
          throw new ConflictException({ code: err.code, message: err.message });
        }
        throw new BadRequestException({ code: err.code, message: err.message });
      }
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get('academic-years')
  async listYears(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const years = await this.connections.withTenantClient(record, async (c) => {
      await reconcileCurrentCalendarByDate(c);
      return listAcademicYears(c);
    });
    return { tenantId: principal.tenantId, academicYears: years };
  }

  @Post('academic-years')
  @HttpCode(201)
  async createYear(
    @Req() req: Request,
    @Body()
    body: { name?: string; startsOn?: string; endsOn?: string; status?: AcademicYearStatus },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const year = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        const wasCompleteBefore = isSetupComplete(await getSetupChecklist(c));
        const next = await createAcademicYearRecord(c, principal.accountId, {
          name: String(body.name ?? ''),
          startsOn: String(body.startsOn ?? ''),
          endsOn: String(body.endsOn ?? ''),
          ...(body.status !== undefined ? { status: body.status } : {}),
        });
        await maybeNotifySuccessfulOnboarded({
          controlPool: this.controlPool,
          tenant: record,
          client: c,
          wasCompleteBefore,
        });
        return next;
      });
      return { tenantId: principal.tenantId, academicYear: year };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('academic-years/:yearId')
  async patchYear(
    @Req() req: Request,
    @Param('yearId') yearId: string,
    @Body()
    body: {
      name?: string;
      startsOn?: string;
      endsOn?: string;
      status?: AcademicYearStatus;
      isCurrent?: boolean;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const year = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return updateAcademicYear(c, yearId, body);
      });
      return { tenantId: principal.tenantId, academicYear: year };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Delete('academic-years/:yearId')
  @HttpCode(200)
  async removeYear(
    @Req() req: Request,
    @Param('yearId') yearId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        await deleteAcademicYear(c, yearId);
      });
      return { tenantId: principal.tenantId, deleted: true };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('grade-levels')
  async listGrades(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const grades = await this.connections.withTenantClient(record, async (c) => {
      await ensureDefaultGradeLevels(c, principal.accountId);
      return listGradeLevels(c);
    });
    return { tenantId: principal.tenantId, gradeLevels: grades };
  }

  @Post('grade-levels')
  @HttpCode(201)
  async createGrade(
    @Req() req: Request,
    @Body()
    body: {
      code?: string;
      displayName?: string;
      educationStage?: EducationStage;
      sequenceNo?: number;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const grade = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return createGradeLevel(c, principal.accountId, {
          code: String(body.code ?? ''),
          displayName: String(body.displayName ?? ''),
          educationStage: (body.educationStage ?? 'OTHER') as EducationStage,
          sequenceNo: Number(body.sequenceNo ?? 0),
        });
      });
      return { tenantId: principal.tenantId, gradeLevel: grade };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('grade-levels/:gradeId')
  async patchGrade(
    @Req() req: Request,
    @Param('gradeId') gradeId: string,
    @Body()
    body: {
      displayName?: string;
      educationStage?: EducationStage;
      sequenceNo?: number;
      active?: boolean;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const grade = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return updateGradeLevel(c, gradeId, body);
      });
      return { tenantId: principal.tenantId, gradeLevel: grade };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Delete('grade-levels/:gradeId')
  @HttpCode(200)
  async removeGrade(
    @Req() req: Request,
    @Param('gradeId') gradeId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        await deleteGradeLevel(c, gradeId);
      });
      return { tenantId: principal.tenantId, deleted: true };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('classes')
  async listClasses(
    @Req() req: Request,
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('campusId') campusId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const classes = await this.connections.withTenantClient(record, async (c) => {
      await ensureDefaultClassesAndArms(c, principal.accountId);
      return listClassGroups(c, {
        ...(academicYearId ? { academicYearId } : {}),
        ...(campusId ? { campusId } : {}),
      });
    });
    return { tenantId: principal.tenantId, classes };
  }

  @Post('classes')
  @HttpCode(201)
  async createClass(
    @Req() req: Request,
    @Body()
    body: {
      academicYearId?: string;
      gradeLevelId?: string;
      campusId?: string | null;
      name?: string;
      capacity?: number | null;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const klass = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return createClassGroup(c, principal.accountId, {
          academicYearId: String(body.academicYearId ?? ''),
          gradeLevelId: String(body.gradeLevelId ?? ''),
          name: String(body.name ?? ''),
          capacity: body.capacity ?? null,
          ...(body.campusId !== undefined ? { campusId: body.campusId } : {}),
        });
      });
      return { tenantId: principal.tenantId, class: klass };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Delete('classes/:classId')
  @HttpCode(204)
  async removeClass(
    @Req() req: Request,
    @Param('classId') classId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        await deleteClassGroup(c, classId);
      });
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('academic-terms')
  async listTerms(
    @Req() req: Request,
    @Query('academicYearId') academicYearId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const terms = await this.connections.withTenantClient(record, async (c) => {
      await reconcileCurrentCalendarByDate(c);
      return listAcademicTerms(c, academicYearId ? { academicYearId } : undefined);
    });
    return { tenantId: principal.tenantId, academicTerms: terms };
  }

  @Get('academic-terms/:termId')
  async getTerm(
    @Req() req: Request,
    @Param('termId') termId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const term = await this.connections.withTenantClient(record, (c) =>
        getAcademicTerm(c, termId),
      );
      return { tenantId: principal.tenantId, academicTerm: term };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('academic-terms')
  @HttpCode(201)
  async createTerm(
    @Req() req: Request,
    @Body()
    body: {
      academicYearId?: string;
      name?: string;
      startsOn?: string;
      endsOn?: string;
      sequenceNo?: number;
      status?: TermStatus;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const term = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return createAcademicTerm(c, principal.accountId, {
          academicYearId: String(body.academicYearId ?? ''),
          name: String(body.name ?? ''),
          startsOn: String(body.startsOn ?? ''),
          endsOn: String(body.endsOn ?? ''),
          sequenceNo: Number(body.sequenceNo ?? 0),
          ...(body.status !== undefined ? { status: body.status } : {}),
        });
      });
      return { tenantId: principal.tenantId, academicTerm: term };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('academic-terms/:termId')
  async patchTerm(
    @Req() req: Request,
    @Param('termId') termId: string,
    @Body()
    body: {
      name?: string;
      startsOn?: string;
      endsOn?: string;
      sequenceNo?: number;
      status?: TermStatus;
      isCurrent?: boolean;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const term = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return updateAcademicTerm(c, termId, body);
      });
      return { tenantId: principal.tenantId, academicTerm: term };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Delete('academic-terms/:termId')
  @HttpCode(200)
  async removeTerm(
    @Req() req: Request,
    @Param('termId') termId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        await deleteAcademicTerm(c, termId);
      });
      return { tenantId: principal.tenantId, deleted: true };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('subjects')
  async listSubjectCatalogue(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const subjects = await this.connections.withTenantClient(record, async (c) => {
      await ensureDefaultSubjects(c, principal.accountId);
      return listSubjects(c);
    });
    return { tenantId: principal.tenantId, subjects };
  }

  @Post('subjects')
  @HttpCode(201)
  async createSubjectRecord(
    @Req() req: Request,
    @Body() body: { code?: string; name?: string; subjectGroup?: string | null },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const subject = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return createSubject(c, principal.accountId, {
          code: String(body.code ?? ''),
          name: String(body.name ?? ''),
          ...(body.subjectGroup !== undefined ? { subjectGroup: body.subjectGroup } : {}),
        });
      });
      return { tenantId: principal.tenantId, subject };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('subjects/:subjectId')
  async patchSubject(
    @Req() req: Request,
    @Param('subjectId') subjectId: string,
    @Body() body: { name?: string; subjectGroup?: string | null; active?: boolean },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const subject = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return updateSubject(c, subjectId, body);
      });
      return { tenantId: principal.tenantId, subject };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('class-subject-offerings')
  async listOfferings(
    @Req() req: Request,
    @Query('classId') classId: string | undefined,
    @Query('academicYearId') academicYearId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const offerings = await this.connections.withTenantClient(record, (c) =>
      listClassSubjectOfferings(c, {
        ...(classId ? { classGroupId: classId } : {}),
        ...(academicYearId ? { academicYearId } : {}),
      }),
    );
    return { tenantId: principal.tenantId, offerings };
  }

  @Post('class-subject-offerings')
  @HttpCode(201)
  async createOffering(
    @Req() req: Request,
    @Body() body: { classGroupId?: string; subjectId?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const offering = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return createClassSubjectOffering(c, principal.accountId, {
          classGroupId: String(body.classGroupId ?? ''),
          subjectId: String(body.subjectId ?? ''),
        });
      });
      return { tenantId: principal.tenantId, offering };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Delete('class-subject-offerings/:offeringId')
  @HttpCode(204)
  async removeOffering(
    @Req() req: Request,
    @Param('offeringId') offeringId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        await deleteClassSubjectOffering(c, offeringId);
      });
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('grading-scheme')
  async getGradingScheme(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const gradingScheme = await this.connections.withTenantClient(record, async (c) =>
      ensureDefaultGradingScheme(c, principal.accountId),
    );
    return { tenantId: principal.tenantId, gradingScheme };
  }

  @Put('grading-scheme')
  async putGradingScheme(
    @Req() req: Request,
    @Body()
    body: {
      name?: string;
      components?: Array<{ key?: string; label?: string; weight?: number; sequenceNo?: number }>;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const gradingScheme = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return saveCurrentGradingScheme(c, principal.accountId, {
          ...(body.name !== undefined ? { name: body.name } : {}),
          components: (body.components ?? []).map((row, index) => ({
            key: String(row.key ?? ''),
            label: String(row.label ?? ''),
            weight: Number(row.weight),
            sequenceNo:
              row.sequenceNo !== undefined ? Number(row.sequenceNo) : index + 1,
          })),
        });
      });
      return { tenantId: principal.tenantId, gradingScheme };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('grading-boundaries')
  async getGradingBoundaries(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const gradeBoundaries = await this.connections.withTenantClient(record, async (c) =>
      ensureDefaultGradeBoundarySet(c, principal.accountId),
    );
    return { tenantId: principal.tenantId, gradeBoundaries };
  }

  @Put('grading-boundaries')
  async putGradingBoundaries(
    @Req() req: Request,
    @Body()
    body: {
      name?: string;
      bands?: Array<{
        gradeLabel?: string;
        minScore?: number;
        maxScore?: number;
        remark?: string;
        sequenceNo?: number;
      }>;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const gradeBoundaries = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return saveCurrentGradeBoundarySet(c, principal.accountId, {
          ...(body.name !== undefined ? { name: body.name } : {}),
          bands: (body.bands ?? []).map((row, index) => ({
            gradeLabel: String(row.gradeLabel ?? ''),
            minScore: Number(row.minScore),
            maxScore: Number(row.maxScore),
            remark: row.remark !== undefined ? String(row.remark) : '',
            sequenceNo:
              row.sequenceNo !== undefined ? Number(row.sequenceNo) : index + 1,
          })),
        });
      });
      return { tenantId: principal.tenantId, gradeBoundaries };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
