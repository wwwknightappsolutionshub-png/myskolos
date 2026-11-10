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
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Pool } from 'pg';
import {
  PayPeriodCreateSchema,
  PayrollEntryCreateSchema,
  PayrollLinePatchSchema,
  PayrollDisputeCreateSchema,
  PayrollDisputeReplySchema,
  PayrollAdvanceCreateSchema,
  PayrollAdvancePatchSchema,
  PayrollRunCreateSchema,
  PayrollTransferSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  approvePayrollEntry,
  calculateDraftPayrollRun,
  createDraftPayrollRun,
  createPayPeriod,
  createPayrollAdvance,
  createPayrollDispute,
  decidePayrollAdvance,
  listPayrollAdvances,
  replyPayrollDispute,
  createPayrollEntry,
  declinePayrollEntry,
  downloadPayrollPayslipPdf,
  exportPayrollBankCsv,
  getPayrollPayslip,
  listPayrollDisputes,
  getPayrollRun,
  listPayPeriods,
  listPayrollEntries,
  listPayrollRuns,
  listPayrollStaffSuggest,
  patchPayrollLine,
  resolvePayrollActor,
  submitOrApprovePayrollRun,
  transferPayrollRun,
} from '@myskolos/db';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { applyPrivateDownloadHeaders, rejectRangeRequests } from './transfer-security.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { dispatchTransactionalEmail } from './email-dispatch.js';
import { dispatchWhatsAppOutbox } from './whatsapp-dispatch.js';

@Controller()
export class PayrollController {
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

  @Get('payroll/periods')
  async listPeriods(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const periods = await this.connections.withTenantClient(record, (c) =>
        listPayPeriods(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, periods };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('payroll/periods')
  async createPeriod(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PayPeriodCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid pay period' });
    }
    try {
      const period = await this.connections.withTenantClient(record, (c) =>
        createPayPeriod(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, period };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('payroll/runs')
  async listRuns(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const runs = await this.connections.withTenantClient(record, (c) =>
        listPayrollRuns(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, runs };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('payroll/runs')
  async createRun(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PayrollRunCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid payroll run' });
    }
    try {
      const run = await this.connections.withTenantClient(record, (c) =>
        createDraftPayrollRun(c, principal.accountId, parsed.data.payPeriodId),
      );
      return { tenantId: principal.tenantId, run };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('payroll/runs/:runId/bank-export.csv')
  async bankExport(
    @Req() req: Request,
    @Res() res: Response,
    @Param('runId') runId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const file = await this.connections.withTenantClient(record, (c) =>
        exportPayrollBankCsv(c, principal.accountId, runId),
      );
      applyPrivateDownloadHeaders(res, {
        contentType: 'text/csv; charset=utf-8',
        filename: file.filename,
      });
      res.status(200).send(file.csv);
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('payroll/runs/:runId')
  async getRun(
    @Req() req: Request,
    @Param('runId') runId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const payload = await this.connections.withTenantClient(record, (c) =>
        getPayrollRun(c, principal.accountId, runId),
      );
      return { tenantId: principal.tenantId, ...payload };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('payroll/runs/:runId/calculate')
  async calculate(
    @Req() req: Request,
    @Param('runId') runId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const run = await this.connections.withTenantClient(record, (c) =>
        calculateDraftPayrollRun(c, principal.accountId, runId),
      );
      return { tenantId: principal.tenantId, run };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('payroll/runs/:runId/lines/:lineId')
  async patchLine(
    @Req() req: Request,
    @Param('runId') runId: string,
    @Param('lineId') lineId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PayrollLinePatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid payroll line' });
    }
    try {
      const run = await this.connections.withTenantClient(record, (c) =>
        patchPayrollLine(c, principal.accountId, runId, lineId, parsed.data.amountKobo),
      );
      return { tenantId: principal.tenantId, run };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('payroll/runs/:runId/finalize')
  @HttpCode(201)
  async finalize(
    @Req() req: Request,
    @Param('runId') runId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const run = await this.connections.withTenantClient(record, (c) =>
        submitOrApprovePayrollRun(c, principal.accountId, runId),
      );
      return { tenantId: principal.tenantId, run };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('payroll/runs/:runId/pay')
  async pay(
    @Req() req: Request,
    @Param('runId') runId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PayrollTransferSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new ForbiddenException({
        code: 'VALIDATION_ERROR',
        message: 'transferReference is required to mark payroll transferred',
      });
    }
    try {
      const run = await this.connections.withTenantClient(record, (c) =>
        transferPayrollRun(c, principal.accountId, runId, parsed.data.transferReference),
      );
      return { tenantId: principal.tenantId, run };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('payroll/staff')
  async suggestStaff(
    @Req() req: Request,
    @Query('q') q?: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const staff = await this.connections.withTenantClient(record, (c) =>
        listPayrollStaffSuggest(c, principal.accountId, q ?? ''),
      );
      return { tenantId: principal.tenantId, staff };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('payroll/entries')
  async listEntries(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const payload = await this.connections.withTenantClient(record, async (c) => {
        const actor = await resolvePayrollActor(c, principal.accountId);
        const entries = await listPayrollEntries(c, principal.accountId);
        return { actor, entries };
      });
      return { tenantId: principal.tenantId, ...payload };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('payroll/entries')
  async createEntry(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PayrollEntryCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid payroll entry' });
    }
    try {
      const created = await this.connections.withTenantClient(record, (c) =>
        createPayrollEntry(c, principal.accountId, parsed.data),
      );
      const emailStatuses: string[] = [];
      const waStatuses: string[] = [];
      if (created.remindBody) {
        for (const target of created.notifyTargets) {
          try {
            const emailResult = await dispatchTransactionalEmail(this.controlPool, {
              to: target.email,
              subject: 'MySkolOS payroll waiting for approval',
              text: [
                `Hello ${target.displayName.replace(/[\r\n]+/g, ' ')},`,
                '',
                created.remindBody,
                '',
                'Open Payroll to approve or decline.',
              ].join('\n'),
              purpose: 'payroll_approval_reminder',
            });
            emailStatuses.push(emailResult.status);
          } catch {
            emailStatuses.push('failed');
          }
          if (target.phoneE164) {
            try {
              const waResult = await dispatchWhatsAppOutbox({
                toPhone: target.phoneE164,
                text: `MySkolOS: ${created.remindBody}`,
                purpose: 'payroll_approval_reminder',
                tenantId: principal.tenantId,
                controlPool: this.controlPool,
              });
              waStatuses.push(waResult.status);
            } catch {
              waStatuses.push('failed');
            }
          } else {
            waStatuses.push('skipped');
          }
        }
      }
      return {
        tenantId: principal.tenantId,
        entry: created.entry,
        notifications: {
          inApp: created.notifyTargets.length,
          email: emailStatuses,
          whatsapp: waStatuses,
        },
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('payroll/entries/:entryId')
  async getEntry(
    @Req() req: Request,
    @Param('entryId') entryId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const payload = await this.connections.withTenantClient(record, (c) =>
        getPayrollPayslip(c, principal.accountId, entryId),
      );
      return { tenantId: principal.tenantId, ...payload };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('payroll/entries/:entryId/payslip')
  async downloadPayslip(
    @Req() req: Request,
    @Res() res: Response,
    @Param('entryId') entryId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const file = await this.connections.withTenantClient(record, (c) =>
        downloadPayrollPayslipPdf(c, principal.accountId, entryId),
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

  @Post('payroll/entries/:entryId/approve')
  @HttpCode(200)
  async approveEntry(
    @Req() req: Request,
    @Param('entryId') entryId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const entry = await this.connections.withTenantClient(record, (c) =>
        approvePayrollEntry(c, principal.accountId, entryId),
      );
      return { tenantId: principal.tenantId, entry };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('payroll/entries/:entryId/decline')
  @HttpCode(200)
  async declineEntry(
    @Req() req: Request,
    @Param('entryId') entryId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const entry = await this.connections.withTenantClient(record, (c) =>
        declinePayrollEntry(c, principal.accountId, entryId),
      );
      return { tenantId: principal.tenantId, entry };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('payroll/disputes')
  async listDisputes(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const disputes = await this.connections.withTenantClient(record, (c) =>
        listPayrollDisputes(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, disputes };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('payroll/entries/:entryId/disputes')
  @HttpCode(200)
  async createDispute(
    @Req() req: Request,
    @Param('entryId') entryId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PayrollDisputeCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({
        code: 'VALIDATION_ERROR',
        message: 'Explain the deduction in 10–800 characters',
      });
    }
    try {
      const created = await this.connections.withTenantClient(record, (c) =>
        createPayrollDispute(c, principal.accountId, entryId, {
          reason: parsed.data.reason,
          ...(parsed.data.lineCode ? { lineCode: parsed.data.lineCode } : {}),
        }),
      );
      const emailStatuses: string[] = [];
      for (const target of created.notifyTargets) {
        try {
          const emailResult = await dispatchTransactionalEmail(this.controlPool, {
            to: target.email,
            subject: 'MySkolOS payslip deduction dispute',
            text: [
              `Hello ${target.displayName.replace(/[\r\n]+/g, ' ')},`,
              '',
              created.remindBody,
              '',
              `Reason: ${parsed.data.reason.replace(/[\r\n]+/g, ' ')}`,
              '',
              'Open Payroll to review the open ticket. This is not a bank transfer.',
            ].join('\n'),
            purpose: 'payroll_deduction_dispute',
          });
          emailStatuses.push(emailResult.status);
        } catch {
          emailStatuses.push('failed');
        }
      }
      return {
        tenantId: principal.tenantId,
        dispute: created.dispute,
        notifications: { inApp: created.notifyTargets.length, email: emailStatuses },
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('payroll/disputes/:disputeId/replies')
  @HttpCode(200)
  async replyDispute(
    @Req() req: Request,
    @Param('disputeId') disputeId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PayrollDisputeReplySchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({
        code: 'VALIDATION_ERROR',
        message: 'Reply must be 2–800 characters',
      });
    }
    try {
      const replied = await this.connections.withTenantClient(record, (c) =>
        replyPayrollDispute(c, principal.accountId, disputeId, parsed.data.body),
      );
      const emailStatuses: string[] = [];
      for (const target of replied.notifyTargets) {
        try {
          const emailResult = await dispatchTransactionalEmail(this.controlPool, {
            to: target.email,
            subject: 'MySkolOS payslip dispute reply',
            text: [
              `Hello ${target.displayName.replace(/[\r\n]+/g, ' ')},`,
              '',
              replied.remindBody,
              '',
              parsed.data.body.replace(/[\r\n]+/g, ' '),
              '',
              'Open Payroll to continue the ticket. This does not change posted pay.',
            ].join('\n'),
            purpose: 'payroll_deduction_dispute',
          });
          emailStatuses.push(emailResult.status);
        } catch {
          emailStatuses.push('failed');
        }
      }
      return {
        tenantId: principal.tenantId,
        dispute: replied.dispute,
        notifications: { inApp: replied.notifyTargets.length, email: emailStatuses },
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('payroll/advances')
  async listAdvances(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const advances = await this.connections.withTenantClient(record, (c) =>
        listPayrollAdvances(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, advances };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('payroll/advances')
  @HttpCode(201)
  async createAdvance(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PayrollAdvanceCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({
        code: 'VALIDATION_ERROR',
        message: 'Amount and a 10–800 character reason are required',
      });
    }
    try {
      const created = await this.connections.withTenantClient(record, (c) =>
        createPayrollAdvance(c, principal.accountId, parsed.data),
      );
      const emailStatuses: string[] = [];
      for (const target of created.notifyTargets) {
        try {
          const emailResult = await dispatchTransactionalEmail(this.controlPool, {
            to: target.email,
            subject: 'MySkolOS salary advance request',
            text: [
              `Hello ${target.displayName.replace(/[\r\n]+/g, ' ')},`,
              '',
              created.remindBody,
              '',
              'Open Payroll to accept, decline or close. This is not a bank transfer.',
            ].join('\n'),
            purpose: 'payroll_advance_request',
          });
          emailStatuses.push(emailResult.status);
        } catch {
          emailStatuses.push('failed');
        }
      }
      return {
        tenantId: principal.tenantId,
        advance: created.advance,
        notifications: { inApp: created.notifyTargets.length, email: emailStatuses },
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('payroll/advances/:advanceId')
  async patchAdvance(
    @Req() req: Request,
    @Param('advanceId') advanceId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PayrollAdvancePatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid advance status' });
    }
    try {
      const advance = await this.connections.withTenantClient(record, (c) =>
        decidePayrollAdvance(c, principal.accountId, advanceId, parsed.data.status),
      );
      return { tenantId: principal.tenantId, advance };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
