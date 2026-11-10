import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  AssessmentCreateSchema,
  AssessmentPatchSchema,
  AssessmentScoresSaveSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  accountHasRole,
  assertCanManageAssessment,
  createAssessment,
  getAssessmentScorebook,
  listAssessmentOfferings,
  listAssessments,
  saveAssessmentScores,
  updateAssessment,
  type AssessmentStatus,
  type AssessmentType,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';

@Controller('assessments')
export class AssessmentsController {
  constructor(
    @Inject(SCHOOL_SESSION) private readonly sessions: SchoolSessionService,
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
  ) {}

  private async tenantFor(req: Request, forwardedHost?: string) {
    const principal = await this.sessions.requirePrincipal(req, forwardedHost);
    const record = await this.registry.resolveActiveByHost(principal.tenantHost);
    if (record.id !== principal.tenantId) {
      throw new ForbiddenException({ code: 'TENANT_MISMATCH' });
    }
    return { principal, record };
  }

  private async requireActor(client: Parameters<typeof accountHasRole>[0], accountId: string) {
    const admin = await accountHasRole(client, accountId, 'school_admin');
    const teacher = await accountHasRole(client, accountId, 'teacher');
    if (!admin && !teacher) {
      throw new TenantAccessError(
        'ASSESSMENT_SCOPE_REQUIRED',
        'Assessments require school_admin or an active subject teaching assignment',
      );
    }
  }

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get('offerings')
  async offerings(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const offerings = await this.connections.withTenantClient(record, async (c) => {
        await this.requireActor(c, principal.accountId);
        return listAssessmentOfferings(c, principal.accountId);
      });
      return { tenantId: principal.tenantId, offerings };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get()
  async list(
    @Req() req: Request,
    @Query('offeringId') offeringId: string | undefined,
    @Query('academicTermId') academicTermId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const assessments = await this.connections.withTenantClient(record, async (c) => {
        await this.requireActor(c, principal.accountId);
        return listAssessments(c, principal.accountId, {
          ...(offeringId ? { offeringId } : {}),
          ...(academicTermId ? { academicTermId } : {}),
        });
      });
      return { tenantId: principal.tenantId, assessments };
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
    const parsed = AssessmentCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid assessment' });
    }
    try {
      const assessment = await this.connections.withTenantClient(record, async (c) => {
        return createAssessment(c, principal.accountId, {
          ...parsed.data,
          assessmentType: parsed.data.assessmentType as AssessmentType,
          status: parsed.data.status as AssessmentStatus | undefined,
        });
      });
      return { tenantId: principal.tenantId, assessment };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':assessmentId')
  async getOne(
    @Req() req: Request,
    @Param('assessmentId') assessmentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const assessment = await this.connections.withTenantClient(record, async (c) => {
        return assertCanManageAssessment(c, principal.accountId, assessmentId);
      });
      return { tenantId: principal.tenantId, assessment };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch(':assessmentId')
  async patch(
    @Req() req: Request,
    @Param('assessmentId') assessmentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = AssessmentPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({
        code: 'VALIDATION_ERROR',
        message: 'Invalid assessment patch',
      });
    }
    try {
      const assessment = await this.connections.withTenantClient(record, async (c) => {
        return updateAssessment(c, principal.accountId, assessmentId, parsed.data);
      });
      return { tenantId: principal.tenantId, assessment };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':assessmentId/scores')
  async scores(
    @Req() req: Request,
    @Param('assessmentId') assessmentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const scorebook = await this.connections.withTenantClient(record, async (c) => {
        return getAssessmentScorebook(c, principal.accountId, assessmentId);
      });
      return { tenantId: principal.tenantId, ...scorebook };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put(':assessmentId/scores')
  async saveScores(
    @Req() req: Request,
    @Param('assessmentId') assessmentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = AssessmentScoresSaveSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid scores payload' });
    }
    try {
      const scorebook = await this.connections.withTenantClient(record, async (c) => {
        return saveAssessmentScores(c, principal.accountId, assessmentId, parsed.data.records);
      });
      return { tenantId: principal.tenantId, ...scorebook };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
