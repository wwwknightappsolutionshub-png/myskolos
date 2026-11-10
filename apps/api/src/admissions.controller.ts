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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { resolveDocMaxBytes } from '@myskolos/db';
import { assertUploadRateAllowed } from './transfer-security.js';
import type { Request } from 'express';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  accountHasRole,
  listApplications,
  getAdmissionPipelineSummary,
  getApplication,
  createApplication,
  updateApplication,
  decideApplication,
  convertApplicationToEnrolment,
  listSchoolDocuments,
  uploadSchoolDocument,
  type AdmissionDecision,
  type AdmissionStatus,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';

@Controller('admissions')
export class AdmissionsController {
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

  @Get('applications')
  async list(
    @Req() req: Request,
    @Query('status') status: AdmissionStatus | undefined,
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('q') q: string | undefined,
    @Query('limit') limit: string | undefined,
    @Query('offset') offset: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const result = await this.connections.withTenantClient(record, (c) =>
      listApplications(c, {
        ...(status ? { status } : {}),
        ...(academicYearId ? { academicYearId } : {}),
        ...(q ? { q } : {}),
        ...(limit ? { limit: Number(limit) } : {}),
        ...(offset ? { offset: Number(offset) } : {}),
      }),
    );
    return { tenantId: principal.tenantId, ...result };
  }

  /** Live status counts for the admissions workspace (school-local). */
  @Get('pipeline')
  async pipeline(
    @Req() req: Request,
    @Query('academicYearId') academicYearId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const pipeline = await this.connections.withTenantClient(record, (c) =>
      getAdmissionPipelineSummary(c, {
        ...(academicYearId ? { academicYearId } : {}),
      }),
    );
    return { tenantId: principal.tenantId, pipeline };
  }

  @Get('applications/:applicationId')
  async get(
    @Req() req: Request,
    @Param('applicationId') applicationId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const { application, documents } = await this.connections.withTenantClient(record, async (c) => {
        const application = await getApplication(c, applicationId);
        const admin = await accountHasRole(c, principal.accountId, 'school_admin');
        const documents = admin
          ? await listSchoolDocuments(c, principal.accountId, {
              ownerType: 'application',
              ownerId: applicationId,
            })
          : [];
        return { application, documents };
      });
      return { tenantId: principal.tenantId, application, documents };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('applications')
  @HttpCode(201)
  async create(
    @Req() req: Request,
    @Body()
    body: {
      academicYearId?: string;
      intendedGradeLevelId?: string | null;
      givenName?: string;
      familyName?: string;
      preferredName?: string | null;
      dateOfBirth?: string;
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
      const application = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return createApplication(c, principal.accountId, {
          academicYearId: String(body.academicYearId ?? ''),
          givenName: String(body.givenName ?? ''),
          familyName: String(body.familyName ?? ''),
          dateOfBirth: String(body.dateOfBirth ?? ''),
          ...(body.intendedGradeLevelId !== undefined
            ? { intendedGradeLevelId: body.intendedGradeLevelId }
            : {}),
          ...(body.preferredName !== undefined ? { preferredName: body.preferredName } : {}),
          guardian: {
            givenName: String(body.guardian?.givenName ?? ''),
            familyName: String(body.guardian?.familyName ?? ''),
            relationship: String(body.guardian?.relationship ?? ''),
            ...(body.guardian?.email !== undefined ? { email: body.guardian.email } : {}),
            ...(body.guardian?.phone !== undefined ? { phone: body.guardian.phone } : {}),
          },
        });
      });
      return { tenantId: principal.tenantId, application };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('applications/:applicationId')
  async patch(
    @Req() req: Request,
    @Param('applicationId') applicationId: string,
    @Body()
    body: {
      givenName?: string;
      familyName?: string;
      preferredName?: string | null;
      dateOfBirth?: string;
      intendedGradeLevelId?: string | null;
      status?: string;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    if (body.status !== undefined) {
      throw new ForbiddenException({
        code: 'STATUS_VIA_DECISION',
        message: 'Use the decision or enrol endpoints; status cannot be patched',
      });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const application = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return updateApplication(c, applicationId, body);
      });
      return { tenantId: principal.tenantId, application };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('applications/:applicationId/decision')
  @HttpCode(200)
  async decide(
    @Req() req: Request,
    @Param('applicationId') applicationId: string,
    @Body() body: { decision?: AdmissionDecision; reason?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const application = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return decideApplication(
          c,
          principal.accountId,
          applicationId,
          (body.decision ?? '') as AdmissionDecision,
          body.reason,
        );
      });
      return { tenantId: principal.tenantId, application };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('applications/:applicationId/enrol')
  @HttpCode(201)
  async enrol(
    @Req() req: Request,
    @Param('applicationId') applicationId: string,
    @Body() body: { classGroupId?: string; classArmId?: string | null },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return convertApplicationToEnrolment(
          c,
          principal.accountId,
          applicationId,
          String(body.classGroupId ?? ''),
          body.classArmId ?? null,
        );
      });
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('applications/:applicationId/documents')
  async listDocuments(
    @Req() req: Request,
    @Param('applicationId') applicationId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const documents = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        await getApplication(c, applicationId);
        return listSchoolDocuments(c, principal.accountId, {
          ownerType: 'application',
          ownerId: applicationId,
        });
      });
      return { tenantId: principal.tenantId, documents };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('applications/:applicationId/documents')
  @HttpCode(201)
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
  async uploadDocument(
    @Req() req: Request,
    @Param('applicationId') applicationId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const initial = await this.tenantFor(req, forwardedHost);
    assertUploadRateAllowed(initial.principal.tenantId, initial.principal.accountId);
    if (!file?.buffer?.length) {
      throw new ForbiddenException({ code: 'FILE_REQUIRED', message: 'file is required' });
    }
    try {
      const fresh = await this.tenantFor(req, forwardedHost);
      if (fresh.principal.sessionId !== initial.principal.sessionId) {
        throw new ForbiddenException({ code: 'SESSION_CHANGED' });
      }
      const document = await this.connections.withTenantClient(fresh.record, async (c) => {
        await this.requireAdmin(c, fresh.principal.accountId);
        await getApplication(c, applicationId);
        return uploadSchoolDocument(c, fresh.principal.accountId, fresh.principal.tenantId, {
          title: String(req.body?.title || file.originalname || 'Admission document'),
          category: 'admission',
          ownerType: 'application',
          ownerId: applicationId,
          originalFilename: file.originalname || 'upload.bin',
          declaredMime: file.mimetype,
          bytes: file.buffer,
        });
      });
      return { tenantId: fresh.principal.tenantId, document };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
