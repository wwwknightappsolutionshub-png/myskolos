import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  ReportCardClassTermSchema,
  ReportCardFormCommentSchema,
  ReportCardHideSubjectSchema,
  ReportCardUnhideSubjectSchema,
  ResultPinSaleCreateSchema,
  ResultPinBatchGenerateSchema,
  ResultPinVoidSchema,
  ResultCheckerCheckSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  clearGradebookServerDraft,
  confirmGradebookSignOff,
  draftGradebookCommentWithAi,
  generateResultPinBatch,
  getGradebookSheet,
  downloadIssuedReportCardPdf,
  draftClassFormComments,
  draftOneFormComment,
  formReviewClassArm,
  generateClassReportCardPdfs,
  generateIssuedReportCardPdf,
  getIssuedReportCard,
  getReportCardClassBoard,
  grantGradebookAccess,
  hideReportCardSubject,
  reopenClassArm,
  issueReportCardsForClass,
  listIssuedReportCards,
  listGradebookClassesForActor,
  listGradebookSubjects,
  listResultPinBatches,
  listResultPinSales,
  createResultPinSale,
  issueResultPinSale,
  redeemResultPinAndLoadCard,
  recomputeGradebookPositions,
  saveComponentOverrides,
  saveGradebookClassSheetPref,
  saveGradebookMarks,
  saveGradebookServerDraft,
  signOffGradebookSheet,
  signOffGradebookStudents,
  unhideReportCardSubject,
  unlockGradebookSheet,
  unlockGradebookStudents,
  updateReportCardFormComment,
  upsertGradebookComment,
  voidResultPin,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { resolveRequestHost } from './host.js';
import { ENV } from './tenant.module.js';
import type { AppEnv } from '@myskolos/contracts';
import {
  applyPrivateDownloadHeaders,
  assertPinCheckRateAllowed,
  rejectRangeRequests,
} from './transfer-security.js';

@Controller()
export class GradeLogbookController {
  constructor(
    @Inject(SCHOOL_SESSION) private readonly sessions: SchoolSessionService,
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
    @Inject(ENV) private readonly env: AppEnv,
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
      if (
        err.code === 'SHEET_NOT_FOUND' ||
        err.code === 'PIN_NOT_FOUND' ||
        err.code === 'REPORT_NOT_FOUND' ||
        err.code === 'CLASS_NOT_FOUND' ||
        err.code === 'TERM_NOT_FOUND' ||
        err.code === 'YEAR_NOT_FOUND' ||
        err.code === 'STAFF_NOT_FOUND' ||
        err.code === 'PDF_NOT_GENERATED'
      ) {
        throw new NotFoundException({ code: err.code, message: err.message });
      }
      if (err.code === 'PIN_CHECK_FAILED') {
        // Public checker: keep message generic; do not differentiate sub-causes.
        throw new ForbiddenException({ code: 'PIN_CHECK_FAILED', message: err.message });
      }
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  private clientIp(req: Request): string {
    const xf = req.headers['x-forwarded-for'];
    if (typeof xf === 'string' && xf.trim()) return xf.split(',')[0]!.trim().slice(0, 64);
    return String(req.socket.remoteAddress ?? 'unknown').slice(0, 64);
  }

  @Get('grades-logbook/classes')
  async classes(
    @Req() req: Request,
    @Query('academicYearId') academicYearId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      // Present query key with empty value = "Select one" (no default year).
      const yearFilter = Object.prototype.hasOwnProperty.call(req.query, 'academicYearId')
        ? String(academicYearId ?? '')
        : null;
      const result = await this.connections.withTenantClient(record, (c) =>
        listGradebookClassesForActor(c, principal.accountId, {
          academicYearId: yearFilter,
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('grades-logbook/class-prefs')
  async classPrefs(
    @Req() req: Request,
    @Body() body: { classGroupId?: string; sheetMode?: 'auto' | 'subject' | 'combined' },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        saveGradebookClassSheetPref(c, principal.accountId, {
          classGroupId: String(body.classGroupId ?? ''),
          sheetMode: body.sheetMode === 'subject' || body.sheetMode === 'combined' ? body.sheetMode : 'auto',
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('grades-logbook/subjects')
  async subjects(
    @Req() req: Request,
    @Query('academicTermId') academicTermId: string,
    @Query('classGroupId') classGroupId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        listGradebookSubjects(c, principal.accountId, {
          academicTermId: String(academicTermId ?? ''),
          classGroupId: String(classGroupId ?? ''),
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('grades-logbook/sheets')
  async sheet(
    @Req() req: Request,
    @Query('academicTermId') academicTermId: string,
    @Query('classGroupId') classGroupId: string,
    @Query('offeringId') offeringId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        getGradebookSheet(c, principal.accountId, {
          academicTermId: String(academicTermId ?? ''),
          classGroupId: String(classGroupId ?? ''),
          offeringId: offeringId ? String(offeringId) : null,
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('grades-logbook/sheets/:sheetId/marks')
  async saveMarks(
    @Req() req: Request,
    @Param('sheetId') sheetId: string,
    @Body() body: { marks?: Array<{ studentId: string; offeringId: string; componentKey: string; score: number | null }> },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const marks = Array.isArray(body.marks) ? body.marks.slice(0, 5000) : [];
      const result = await this.connections.withTenantClient(record, (c) =>
        saveGradebookMarks(c, principal.accountId, {
          sheetId,
          marks,
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('grades-logbook/sheets/:sheetId/draft')
  async saveDraft(
    @Req() req: Request,
    @Param('sheetId') sheetId: string,
    @Body() body: { payload?: unknown },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        saveGradebookServerDraft(c, principal.accountId, {
          sheetId,
          payload: body.payload ?? {},
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('grades-logbook/sheets/:sheetId/draft/clear')
  @HttpCode(200)
  async clearDraft(
    @Req() req: Request,
    @Param('sheetId') sheetId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        clearGradebookServerDraft(c, principal.accountId, sheetId),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('grades-logbook/sheets/:sheetId/sign-off')
  @HttpCode(200)
  async signOff(
    @Req() req: Request,
    @Param('sheetId') sheetId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        signOffGradebookSheet(c, principal.accountId, sheetId),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('grades-logbook/sheets/:sheetId/student-sign-off')
  @HttpCode(200)
  async studentSignOff(
    @Req() req: Request,
    @Param('sheetId') sheetId: string,
    @Body() body: { studentIds?: string[] },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        signOffGradebookStudents(c, principal.accountId, {
          sheetId,
          studentIds: Array.isArray(body.studentIds) ? body.studentIds : [],
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('grades-logbook/sheets/:sheetId/student-unlock')
  @HttpCode(200)
  async studentUnlock(
    @Req() req: Request,
    @Param('sheetId') sheetId: string,
    @Body() body: { studentIds?: string[] },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        unlockGradebookStudents(c, principal.accountId, {
          sheetId,
          studentIds: Array.isArray(body.studentIds) ? body.studentIds : [],
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('grades-logbook/sheets/:sheetId/confirm-sign-off')
  @HttpCode(200)
  async confirmSignOff(
    @Req() req: Request,
    @Param('sheetId') sheetId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        confirmGradebookSignOff(c, principal.accountId, sheetId),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('grades-logbook/sheets/:sheetId/unlock')
  @HttpCode(200)
  async unlock(
    @Req() req: Request,
    @Param('sheetId') sheetId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        unlockGradebookSheet(c, principal.accountId, sheetId),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('grades-logbook/positions/recompute')
  @HttpCode(200)
  async recompute(
    @Req() req: Request,
    @Body()
    body: {
      classGroupId?: string;
      academicTermId?: string;
      scope?: 'subject' | 'class';
      offeringId?: string | null;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        recomputeGradebookPositions(c, principal.accountId, {
          classGroupId: String(body.classGroupId ?? ''),
          academicTermId: String(body.academicTermId ?? ''),
          scope: body.scope === 'subject' ? 'subject' : 'class',
          offeringId: body.offeringId ?? null,
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('grades-logbook/component-overrides')
  async overrides(
    @Req() req: Request,
    @Body()
    body: {
      classGroupId?: string;
      academicTermId?: string;
      components?: Array<{ key: string; label?: string; maxScore: number; weight: number; sequenceNo?: number }>;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const components = await this.connections.withTenantClient(record, (c) =>
        saveComponentOverrides(c, principal.accountId, {
          classGroupId: String(body.classGroupId ?? ''),
          academicTermId: String(body.academicTermId ?? ''),
          components: Array.isArray(body.components) ? body.components : [],
        }),
      );
      return { tenantId: principal.tenantId, components };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('grades-logbook/access-grants')
  @HttpCode(201)
  async grant(
    @Req() req: Request,
    @Body()
    body: {
      classGroupId?: string;
      staffProfileId?: string;
      canEnterMarks?: boolean;
      canComment?: boolean;
      canSignOff?: boolean;
      startsOn?: string;
      endsOn?: string | null;
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        grantGradebookAccess(c, principal.accountId, {
          classGroupId: String(body.classGroupId ?? ''),
          staffProfileId: String(body.staffProfileId ?? ''),
          canEnterMarks: Boolean(body.canEnterMarks),
          canComment: body.canComment !== false,
          canSignOff: Boolean(body.canSignOff),
          startsOn: String(body.startsOn ?? ''),
          endsOn: body.endsOn ?? null,
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('grades-logbook/sheets/:sheetId/comments')
  @HttpCode(200)
  async comments(
    @Req() req: Request,
    @Param('sheetId') sheetId: string,
    @Body()
    body: {
      studentId?: string;
      offeringId?: string | null;
      draftText?: string | null;
      accept?: boolean;
      draftWithAi?: boolean;
      context?: {
        studentName?: string;
        subjectName?: string;
        gradeLabel?: string | null;
        termPercent?: number | null;
        attendanceNote?: string | null;
      };
    },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      let draftText = body.draftText;
      if (body.draftWithAi) {
        const apiKey =
          (this.env as { GRADEBOOK_AI_API_KEY?: string }).GRADEBOOK_AI_API_KEY ||
          process.env.GRADEBOOK_AI_API_KEY ||
          process.env.OPENAI_API_KEY;
        draftText = await draftGradebookCommentWithAi({
          apiKey,
          studentName: body.context?.studentName ?? 'Student',
          subjectName: body.context?.subjectName ?? 'Subject',
          gradeLabel: body.context?.gradeLabel ?? null,
          termPercent: body.context?.termPercent ?? null,
          attendanceNote: body.context?.attendanceNote ?? null,
        });
      }
      const result = await this.connections.withTenantClient(record, (c) =>
        upsertGradebookComment(c, principal.accountId, {
          sheetId,
          studentId: String(body.studentId ?? ''),
          offeringId: body.offeringId ?? null,
          draftText: draftText ?? null,
          accept: Boolean(body.accept),
        }),
      );
      return { tenantId: principal.tenantId, ...result, draftText };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('report-cards/board')
  async board(
    @Req() req: Request,
    @Query('classGroupId') classGroupId: string,
    @Query('academicTermId') academicTermId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        getReportCardClassBoard(c, principal.accountId, {
          classGroupId: String(classGroupId ?? ''),
          academicTermId: String(academicTermId ?? ''),
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('report-cards/hidden-subjects')
  @HttpCode(200)
  async hideSubject(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = ReportCardHideSubjectSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid hide-subject request' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        hideReportCardSubject(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('report-cards/hidden-subjects/unhide')
  @HttpCode(200)
  async unhideSubject(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = ReportCardUnhideSubjectSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid unhide request' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        unhideReportCardSubject(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('report-cards/board/form-review')
  @HttpCode(200)
  async formReview(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = ReportCardClassTermSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid class/term' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        formReviewClassArm(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('report-cards/board/reopen')
  @HttpCode(200)
  async reopenArm(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = ReportCardClassTermSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid class/term' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        reopenClassArm(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('report-cards/board/draft-comments')
  @HttpCode(200)
  async draftComments(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = ReportCardClassTermSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid class/term' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        draftClassFormComments(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('report-cards/pdfs')
  @HttpCode(200)
  async generateClassPdfs(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = ReportCardClassTermSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid class/term' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        generateClassReportCardPdfs(c, principal.accountId, record.id, parsed.data),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('report-cards')
  async listCards(
    @Req() req: Request,
    @Query('classGroupId') classGroupId: string,
    @Query('academicTermId') academicTermId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        listIssuedReportCards(c, principal.accountId, {
          classGroupId: String(classGroupId ?? ''),
          academicTermId: String(academicTermId ?? ''),
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('report-cards/issue')
  @HttpCode(200)
  async issueCards(
    @Req() req: Request,
    @Body() body: { classGroupId?: string; academicTermId?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        issueReportCardsForClass(c, principal.accountId, {
          classGroupId: String(body.classGroupId ?? ''),
          academicTermId: String(body.academicTermId ?? ''),
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('report-cards/:studentId/pdf')
  @HttpCode(200)
  async generateOnePdf(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: { academicTermId?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        generateIssuedReportCardPdf(
          c,
          principal.accountId,
          record.id,
          studentId,
          String(body.academicTermId ?? ''),
        ),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('report-cards/:studentId/pdf')
  async downloadPdf(
    @Req() req: Request,
    @Res() res: Response,
    @Param('studentId') studentId: string,
    @Query('academicTermId') academicTermId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const file = await this.connections.withTenantClient(record, (c) =>
        downloadIssuedReportCardPdf(c, principal.accountId, studentId, String(academicTermId ?? '')),
      );
      applyPrivateDownloadHeaders(res, {
        contentType: file.contentType,
        filename: file.filename,
      });
      res.status(200).send(file.bytes);
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('report-cards/:studentId/draft-comment')
  @HttpCode(200)
  async draftOne(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: { academicTermId?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        draftOneFormComment(c, principal.accountId, {
          studentId,
          academicTermId: String(body.academicTermId ?? ''),
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('report-cards/:studentId/form-comment')
  @HttpCode(200)
  async formComment(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = ReportCardFormCommentSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid comment' });
    }
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        updateReportCardFormComment(c, principal.accountId, {
          studentId,
          academicTermId: parsed.data.academicTermId,
          text: parsed.data.text,
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('report-cards/:studentId')
  async getCard(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Query('academicTermId') academicTermId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        getIssuedReportCard(c, principal.accountId, studentId, String(academicTermId ?? '')),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('result-pins')
  pinCatalogue() {
    throw new NotFoundException({
      code: 'CR_12_PIN_CATALOGUE_DISABLED',
      message: 'PIN catalogue is not published. Parent checkout is Wave 9 Paystack, not GET /result-pins.',
    });
  }

  @Get('result-pins/batches')
  async pinBatches(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const batches = await this.connections.withTenantClient(record, (c) =>
        listResultPinBatches(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, batches };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('result-pins/batches')
  @HttpCode(201)
  async generatePins(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = ResultPinBatchGenerateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid PIN batch' });
    }
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        generateResultPinBatch(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('result-pin-sales')
  async pinSales(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const sales = await this.connections.withTenantClient(record, (c) =>
        listResultPinSales(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, sales };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('result-pin-sales')
  @HttpCode(201)
  async createPinSale(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = ResultPinSaleCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid PIN sale' });
    }
    try {
      const sale = await this.connections.withTenantClient(record, (c) =>
        createResultPinSale(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, sale };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('result-pin-sales/:saleId/issue')
  @HttpCode(200)
  async issuePinSale(
    @Req() req: Request,
    @Param('saleId') saleId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const sale = await this.connections.withTenantClient(record, (c) =>
        issueResultPinSale(c, principal.accountId, saleId),
      );
      return { tenantId: principal.tenantId, sale };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('result-pins/void')
  @HttpCode(200)
  async voidPin(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = ResultPinVoidSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid PIN void' });
    }
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        voidResultPin(c, principal.accountId, parsed.data.serial),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  /** Public result checker — tenant host; consumes one PIN use on success only. */
  @Post('result-checker/check')
  @HttpCode(200)
  async checkResult(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const parsed = ResultCheckerCheckSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid result check' });
    }
    try {
      const host = resolveRequestHost(req, forwardedHost);
      assertPinCheckRateAllowed(host, this.clientIp(req));
      const record = await this.registry.resolveActiveByHost(host);
      const result = await this.connections.withTenantClient(record, (c) =>
        redeemResultPinAndLoadCard(c, parsed.data),
      );
      return {
        tenantId: record.id,
        student: result.student,
        reportCard: result.reportCard,
        usesRemaining: result.usesRemaining,
      };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
