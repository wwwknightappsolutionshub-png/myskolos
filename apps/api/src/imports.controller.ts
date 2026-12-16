import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';
import { ImportCommitSchema, ImportMappingSchema } from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  buildImportErrorCsv,
  commitStudentImportAtomic,
  reverseStudentImportAtomic,
  getImportJob,
  listImportJobs,
  listImportRows,
  requireStudentImportAdmin,
  studentImportSampleCsv,
  guardianImportSampleCsv,
  teacherImportSampleCsv,
  resolveImportMaxBytes,
  uploadStudentImport,
  saveImportMapping,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { RequireSchoolSessionGuard } from './school-auth.guard.js';
import {
  applyPrivateDownloadHeaders,
  assertUploadRateAllowed,
  rejectRangeRequests,
} from './transfer-security.js';

@Controller('imports')
@UseGuards(RequireSchoolSessionGuard)
export class ImportsController {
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

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get()
  async list(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const jobs = await this.connections.withTenantClient(record, (c) =>
        listImportJobs(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, jobs };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post()
  @HttpCode(201)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: resolveImportMaxBytes(),
        files: 1,
        fields: 8,
        parts: 12,
        headerPairs: 40,
      },
    }),
  )
  async upload(
    @Req() req: Request,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const initial = await this.tenantFor(req, forwardedHost);
    assertUploadRateAllowed(initial.principal.tenantId, initial.principal.accountId);
    if (!file?.buffer?.length) {
      throw new ForbiddenException({ code: 'FILE_REQUIRED', message: 'file is required' });
    }
    const entityType = String(req.body?.entityType || 'students');
    if (entityType !== 'students' && entityType !== 'guardians' && entityType !== 'teachers') {
      throw new ForbiddenException({
        code: 'IMPORT_ENTITY_UNSUPPORTED',
        message: 'Imports support students, guardians, or teachers',
      });
    }
    try {
      const fresh = await this.tenantFor(req, forwardedHost);
      if (fresh.principal.sessionId !== initial.principal.sessionId) {
        throw new ForbiddenException({ code: 'SESSION_CHANGED' });
      }
      const result = await this.connections.withTenantClient(fresh.record, (c) =>
        uploadStudentImport(c, fresh.principal.accountId, fresh.principal.tenantId, {
          originalFilename: file.originalname || 'import.csv',
          declaredMime: file.mimetype,
          bytes: file.buffer,
          entityType,
        }),
      );
      return { tenantId: fresh.principal.tenantId, job: result.job, rows: result.rows };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('students-template.csv')
  async sampleCsv(
    @Req() req: Request,
    @Res() res: Response,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, (c) =>
        requireStudentImportAdmin(c, principal.accountId),
      );
    } catch (err) {
      this.mapErr(err);
    }
    applyPrivateDownloadHeaders(res, {
      contentType: 'text/csv; charset=utf-8',
      filename: 'myskolos-student-import-sample.csv',
    });
    res.status(200).send(studentImportSampleCsv());
  }

  @Get('guardians-template.csv')
  async sampleGuardianCsv(
    @Req() req: Request,
    @Res() res: Response,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, (c) =>
        requireStudentImportAdmin(c, principal.accountId),
      );
    } catch (err) {
      this.mapErr(err);
    }
    applyPrivateDownloadHeaders(res, {
      contentType: 'text/csv; charset=utf-8',
      filename: 'myskolos-guardian-import-sample.csv',
    });
    res.status(200).send(guardianImportSampleCsv());
  }

  @Get('teachers-template.csv')
  async sampleTeacherCsv(
    @Req() req: Request,
    @Res() res: Response,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, (c) =>
        requireStudentImportAdmin(c, principal.accountId),
      );
    } catch (err) {
      this.mapErr(err);
    }
    applyPrivateDownloadHeaders(res, {
      contentType: 'text/csv; charset=utf-8',
      filename: 'myskolos-teacher-import-sample.csv',
    });
    res.status(200).send(teacherImportSampleCsv());
  }

  @Post(':jobId/mapping')
  @HttpCode(200)
  async mapping(
    @Req() req: Request,
    @Param('jobId') jobId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = ImportMappingSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'IMPORT_MAP_INVALID', message: 'mapping is required' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        saveImportMapping(c, principal.accountId, jobId, parsed.data.mapping),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':jobId')
  async getOne(
    @Req() req: Request,
    @Param('jobId') jobId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const [job, rows] = await this.connections.withTenantClient(record, async (c) => {
        const j = await getImportJob(c, principal.accountId, jobId);
        const r = await listImportRows(c, principal.accountId, jobId);
        return [j, r] as const;
      });
      return { tenantId: principal.tenantId, job, rows };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':jobId/errors.csv')
  async errorCsv(
    @Req() req: Request,
    @Res() res: Response,
    @Param('jobId') jobId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const rows = await this.connections.withTenantClient(record, (c) =>
        listImportRows(c, principal.accountId, jobId),
      );
      await this.tenantFor(req, forwardedHost);
      const csv = buildImportErrorCsv(rows);
      applyPrivateDownloadHeaders(res, {
        contentType: 'text/csv; charset=utf-8',
        filename: 'import-errors.csv',
      });
      res.status(200).send(csv);
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':jobId/commit')
  @HttpCode(200)
  async commit(
    @Req() req: Request,
    @Param('jobId') jobId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const initial = await this.tenantFor(req, forwardedHost);
    const parsed = ImportCommitSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({
        code: 'IMPORT_IDEMPOTENCY_REQUIRED',
        message: 'idempotencyKey required',
      });
    }
    try {
      // Final authorization immediately before durable commit.
      const fresh = await this.tenantFor(req, forwardedHost);
      if (fresh.principal.sessionId !== initial.principal.sessionId) {
        throw new ForbiddenException({ code: 'SESSION_CHANGED' });
      }
      const job = await this.connections.withTenantClient(fresh.record, (c) =>
        commitStudentImportAtomic(c, fresh.principal.accountId, jobId, parsed.data.idempotencyKey),
      );
      return { tenantId: fresh.principal.tenantId, job };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post(':jobId/reverse')
  @HttpCode(200)
  async reverse(
    @Req() req: Request,
    @Param('jobId') jobId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const initial = await this.tenantFor(req, forwardedHost);
    try {
      const fresh = await this.tenantFor(req, forwardedHost);
      if (fresh.principal.sessionId !== initial.principal.sessionId) {
        throw new ForbiddenException({ code: 'SESSION_CHANGED' });
      }
      const job = await this.connections.withTenantClient(fresh.record, (c) =>
        reverseStudentImportAtomic(c, fresh.principal.accountId, jobId),
      );
      return { tenantId: fresh.principal.tenantId, job };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
