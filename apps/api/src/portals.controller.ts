import {
  Body,
  Controller,
  Delete,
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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Request } from 'express';
import type { Pool } from 'pg';
import {
  PortalExeatCreateSchema,
  PortalGuardianAccessSchema,
  PortalHomeworkCreateSchema,
  PortalLeaveCreateSchema,
  PortalLibraryIssueSchema,
  PortalLibraryRequestCreateSchema,
  PortalLibraryRequestPatchSchema,
  PortalLibraryTitleCreateSchema,
  PortalPickupCreateSchema,
  PortalResultCheckSchema,
  PortalStudentAccessSchema,
  LibraryHoldCreateSchema,
  LibraryFineAdjustSchema,
  LibraryRulesPutSchema,
  StaffSelfPatchSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  addPortalPickup,
  checkPortalResultPin,
  createFamilyLeaveRequest,
  createHomeworkTask,
  createLibraryLoanRequest,
  createStaffLibraryTitle,
  decideLibraryLoanRequest,
  getPortalAttendance,
  getPortalChildTools,
  getPortalContext,
  getPortalFamilyHome,
  getPortalInvoice,
  getPortalPublishedResult,
  getPortalStudent,
  getStaffPortalHome,
  issueLibraryLoan,
  adjustLibraryFine,
  cancelLibraryHold,
  getLibraryRules,
  listLibraryHolds,
  placeLibraryHold,
  putLibraryRules,
  listPortalChildren,
  listPortalInvoices,
  listPortalPublishedResults,
  listFamilyLibraryCatalog,
  listStaffLibraryCatalog,
  listStaffLibraryLoanRequests,
  listStaffLibraryLoans,
  markPortalHomework,
  provisionGuardianPortalAccess,
  provisionStudentPortalAccess,
  removePortalPickup,
  requestPortalLeave,
  resolveDocMaxBytes,
  returnLibraryLoan,
  setLinkedStaffPhoto,
  staffProfileForAccount,
  updateOwnStaffProfile,
  uploadSchoolDocument,
} from '@myskolos/db';
import { assertPinCheckRateAllowed } from './transfer-security.js';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { dispatchTransactionalEmail } from './email-dispatch.js';

@Controller('portal')
export class PortalsController {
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

  @Get('me')
  async me(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const context = await this.connections.withTenantClient(record, (c) =>
        getPortalContext(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, context };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('staff')
  async patchStaff(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = StaffSelfPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid staff profile' });
    }
    try {
      const staff = await this.connections.withTenantClient(record, (c) =>
        updateOwnStaffProfile(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, staff };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('staff/photo')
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
  async uploadStaffPhoto(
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
        const staff = await staffProfileForAccount(c, principal.accountId);
        if (!staff) {
          throw new TenantAccessError(
            'PORTAL_STAFF_REQUIRED',
            'Staff portal needs a linked staff directory profile.',
          );
        }
        const document = await uploadSchoolDocument(c, principal.accountId, principal.tenantId, {
          title: 'Staff photo',
          category: 'staff',
          ownerType: 'staff',
          ownerId: staff.id,
          originalFilename: file.originalname || 'photo.jpg',
          declaredMime: file.mimetype,
          bytes: file.buffer,
          allowOwnStaffPhoto: true,
        });
        const linked = await setLinkedStaffPhoto(c, principal.accountId, document.id);
        return { ...linked, document };
      });
      return { tenantId: principal.tenantId, ...data };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('staff')
  async staff(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const staff = await this.connections.withTenantClient(record, (c) =>
        getStaffPortalHome(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...staff };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('children')
  async children(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const children = await this.connections.withTenantClient(record, (c) =>
        listPortalChildren(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, children };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('children/:studentId')
  async child(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const payload = await this.connections.withTenantClient(record, (c) =>
        getPortalStudent(c, principal.accountId, studentId),
      );
      return { tenantId: principal.tenantId, ...payload };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('children/:studentId/attendance')
  async attendance(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const attendance = await this.connections.withTenantClient(record, (c) =>
        getPortalAttendance(c, principal.accountId, studentId),
      );
      return { tenantId: principal.tenantId, ...attendance };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('children/:studentId/results')
  async results(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const results = await this.connections.withTenantClient(record, (c) =>
        listPortalPublishedResults(c, principal.accountId, studentId),
      );
      return { tenantId: principal.tenantId, results };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('children/:studentId/results/:snapshotId')
  async result(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Param('snapshotId') snapshotId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        getPortalPublishedResult(c, principal.accountId, studentId, snapshotId),
      );
      return { tenantId: principal.tenantId, result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('children/:studentId/invoices')
  async invoices(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const invoices = await this.connections.withTenantClient(record, (c) =>
        listPortalInvoices(c, principal.accountId, studentId),
      );
      return { tenantId: principal.tenantId, invoices };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('children/:studentId/invoices/:invoiceId')
  async invoice(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Param('invoiceId') invoiceId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const payload = await this.connections.withTenantClient(record, (c) =>
        getPortalInvoice(c, principal.accountId, studentId, invoiceId),
      );
      return { tenantId: principal.tenantId, ...payload };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('family-home')
  async familyHome(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const home = await this.connections.withTenantClient(record, (c) =>
        getPortalFamilyHome(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...home };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('children/:studentId/tools')
  async childTools(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const tools = await this.connections.withTenantClient(record, (c) =>
        getPortalChildTools(c, principal.accountId, studentId),
      );
      return { tenantId: principal.tenantId, tools };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('children/:studentId/pickup')
  @HttpCode(201)
  async addPickup(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PortalPickupCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid collector' });
    }
    try {
      const pickup = await this.connections.withTenantClient(record, (c) =>
        addPortalPickup(c, principal.accountId, studentId, parsed.data),
      );
      return { tenantId: principal.tenantId, pickup };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Delete('children/:studentId/pickup/:pickupId')
  @HttpCode(204)
  async removePickup(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Param('pickupId') pickupId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, (c) =>
        removePortalPickup(c, principal.accountId, studentId, pickupId),
      );
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('children/:studentId/leave')
  @HttpCode(201)
  async leave(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PortalLeaveCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid leave request' });
    }
    try {
      const leave = await this.connections.withTenantClient(record, (c) =>
        requestPortalLeave(c, principal.accountId, studentId, parsed.data),
      );
      return { tenantId: principal.tenantId, leave };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('children/:studentId/exeats')
  @HttpCode(201)
  async exeat(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PortalExeatCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid leave request' });
    }
    try {
      const created = await this.connections.withTenantClient(record, (c) =>
        createFamilyLeaveRequest(c, principal.accountId, studentId, parsed.data),
      );
      const email = await this.mailAdmins(created.emailTargets, {
        subject: 'MySkolOS leave / exeat request',
        text: created.remindBody,
        purpose: 'family_leave_request',
      });
      return {
        tenantId: principal.tenantId,
        request: created.request,
        notifications: { inApp: created.notifyTargets.length, email },
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('children/:studentId/library-catalog')
  async libraryCatalog(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const titles = await this.connections.withTenantClient(record, (c) =>
        listFamilyLibraryCatalog(c, principal.accountId, studentId),
      );
      return { tenantId: principal.tenantId, titles };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('children/:studentId/library-requests')
  @HttpCode(201)
  async libraryRequest(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PortalLibraryRequestCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid loan request' });
    }
    try {
      const created = await this.connections.withTenantClient(record, (c) =>
        createLibraryLoanRequest(c, principal.accountId, studentId, parsed.data),
      );
      const email = await this.mailAdmins(created.emailTargets, {
        subject: 'MySkolOS library loan request',
        text: created.remindBody,
        purpose: 'library_loan_request',
      });
      return {
        tenantId: principal.tenantId,
        request: created.request,
        notifications: { inApp: created.notifyTargets.length, email },
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('library/requests')
  async listLibraryRequests(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const requests = await this.connections.withTenantClient(record, (c) =>
        listStaffLibraryLoanRequests(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, requests };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('library/requests/:requestId')
  async patchLibraryRequest(
    @Req() req: Request,
    @Param('requestId') requestId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PortalLibraryRequestPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid status' });
    }
    try {
      const request = await this.connections.withTenantClient(record, (c) =>
        decideLibraryLoanRequest(c, principal.accountId, requestId, parsed.data.status),
      );
      return { tenantId: principal.tenantId, request };
    } catch (err) {
      this.mapErr(err);
    }
  }

  private async mailAdmins(
    targets: Array<{ email: string; displayName: string }>,
    message: { subject: string; text: string; purpose: string },
  ): Promise<string[]> {
    const statuses: string[] = [];
    for (const target of targets) {
      try {
        const emailResult = await dispatchTransactionalEmail(this.controlPool, {
          to: target.email,
          subject: message.subject,
          text: [
            `Hello ${target.displayName.replace(/[\r\n]+/g, ' ')},`,
            '',
            message.text,
            '',
            'Open MySkolOS on this school host to review the request.',
          ].join('\n'),
          purpose: message.purpose,
        });
        statuses.push(emailResult.status);
      } catch {
        statuses.push('failed');
      }
    }
    return statuses;
  }

  @Post('children/:studentId/homework/:taskId/submit')
  @HttpCode(204)
  async submitHomework(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Param('taskId') taskId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, (c) =>
        markPortalHomework(c, principal.accountId, studentId, taskId),
      );
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('children/:studentId/result-check')
  @HttpCode(200)
  async resultCheck(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PortalResultCheckSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'PIN is required' });
    }
    try {
      assertPinCheckRateAllowed(principal.tenantHost, this.clientIp(req));
      const result = await this.connections.withTenantClient(record, (c) =>
        checkPortalResultPin(c, principal.accountId, studentId, parsed.data.pinCode),
      );
      return {
        tenantId: principal.tenantId,
        student: result.student,
        reportCard: result.reportCard,
        usesRemaining: result.usesRemaining,
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('homework')
  @HttpCode(201)
  async createHomework(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PortalHomeworkCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid homework' });
    }
    try {
      const task = await this.connections.withTenantClient(record, (c) =>
        createHomeworkTask(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, task };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('library/catalog')
  @HttpCode(201)
  async createStaffLibraryCatalogTitle(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PortalLibraryTitleCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid catalogue title' });
    }
    try {
      const title = await this.connections.withTenantClient(record, (c) =>
        createStaffLibraryTitle(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, title };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('library/catalog')
  async staffLibraryCatalog(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const titles = await this.connections.withTenantClient(record, (c) =>
        listStaffLibraryCatalog(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, titles };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('library/loans')
  async staffLibraryLoans(
    @Req() req: Request,
    @Query('overdue') overdue: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const loans = await this.connections.withTenantClient(record, (c) =>
        listStaffLibraryLoans(c, principal.accountId, overdue === '1' || overdue === 'true'),
      );
      return { tenantId: principal.tenantId, loans };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('library/loans')
  @HttpCode(201)
  async issueLoan(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PortalLibraryIssueSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid loan' });
    }
    try {
      const loan = await this.connections.withTenantClient(record, (c) =>
        issueLibraryLoan(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, loan };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('library/holds')
  async libraryHolds(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const holds = await this.connections.withTenantClient(record, (c) =>
        listLibraryHolds(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, holds };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('library/holds')
  @HttpCode(201)
  async placeHold(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = LibraryHoldCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid hold' });
    }
    try {
      const hold = await this.connections.withTenantClient(record, (c) =>
        placeLibraryHold(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, hold };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('library/holds/:holdId/cancel')
  @HttpCode(204)
  async cancelHold(
    @Req() req: Request,
    @Param('holdId') holdId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, (c) =>
        cancelLibraryHold(c, principal.accountId, holdId),
      );
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('library/rules')
  async libraryRules(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const rules = await this.connections.withTenantClient(record, (c) =>
        getLibraryRules(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, rules };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('library/rules')
  async saveLibraryRules(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = LibraryRulesPutSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid library rules' });
    }
    try {
      const rules = await this.connections.withTenantClient(record, (c) =>
        putLibraryRules(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, rules };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('library/loans/:loanId/fine')
  async adjustFine(
    @Req() req: Request,
    @Param('loanId') loanId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = LibraryFineAdjustSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid fine' });
    }
    try {
      const fine = await this.connections.withTenantClient(record, (c) =>
        adjustLibraryFine(c, principal.accountId, loanId, parsed.data),
      );
      return { tenantId: principal.tenantId, fine };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('library/loans/:loanId/return')
  @HttpCode(204)
  async returnLoan(
    @Req() req: Request,
    @Param('loanId') loanId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      await this.connections.withTenantClient(record, (c) =>
        returnLibraryLoan(c, principal.accountId, loanId),
      );
    } catch (err) {
      this.mapErr(err);
    }
  }

  private clientIp(req: Request): string {
    const xf = req.headers['x-forwarded-for'];
    if (typeof xf === 'string' && xf.trim()) return xf.split(',')[0]!.trim().slice(0, 64);
    return String(req.socket.remoteAddress ?? 'unknown').slice(0, 64);
  }

  @Post('access/guardian')
  @HttpCode(201)
  async guardianAccess(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PortalGuardianAccessSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid portal access' });
    }
    try {
      const access = await this.connections.withTenantClient(record, (c) =>
        provisionGuardianPortalAccess(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, access };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('access/student')
  @HttpCode(201)
  async studentAccess(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PortalStudentAccessSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid portal access' });
    }
    try {
      const access = await this.connections.withTenantClient(record, (c) =>
        provisionStudentPortalAccess(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, access };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
