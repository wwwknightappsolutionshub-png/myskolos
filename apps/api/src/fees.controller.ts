import {
  BadRequestException,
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
import type { Pool } from 'pg';
import type { Request, Response } from 'express';
import {
  FeeScheduleCreateSchema,
  FeeSchedulePatchSchema,
  InvoiceGenerateSchema,
  InvoiceVoidSchema,
  LedgerTermQuerySchema,
  PaymentCreateSchema,
  PaymentRefundSchema,
  PaymentReverseSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  createFeeSchedule,
  generateInvoices,
  getAccountsHub,
  getFeeSchedule,
  getInvoice,
  downloadPaymentReceiptPdf,
  getPayment,
  listFeeSchedules,
  listInvoices,
  listPayments,
  listStudentFeeAccounts,
  recordManualPayment,
  recordPaymentRefund,
  reversePayment,
  setFeeScheduleStatus,
  setInvoicePaymentPromise,
  setInvoiceSchoolTransport,
  updateFeeSchedule,
  voidInvoice,
} from '@myskolos/db';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { auditAndAlertSchoolSecurity } from './auth-security-helpers.js';
import { startStaffFeeCheckout } from './paystack-dispatch.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { applyPrivateDownloadHeaders, rejectRangeRequests } from './transfer-security.js';

@Controller()
export class FeesController {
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
      if (
        err.code === 'PAYSTACK_DISABLED' ||
        err.code === 'PAYSTACK_LIVE_INCOMPLETE' ||
        err.code === 'INVOICE_NOT_PAYABLE'
      ) {
        throw new BadRequestException({ code: err.code, message: err.message });
      }
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get('fees/schedules')
  async listSchedules(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const schedules = await this.connections.withTenantClient(record, (c) =>
        listFeeSchedules(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, schedules };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('fees/schedules')
  @HttpCode(201)
  async createSchedule(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = FeeScheduleCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid fee schedule' });
    }
    try {
      const schedule = await this.connections.withTenantClient(record, (c) =>
        createFeeSchedule(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, schedule };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('fees/schedules/:scheduleId')
  async getSchedule(
    @Req() req: Request,
    @Param('scheduleId') scheduleId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const schedule = await this.connections.withTenantClient(record, (c) =>
        getFeeSchedule(c, principal.accountId, scheduleId),
      );
      return { tenantId: principal.tenantId, schedule };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('fees/schedules/:scheduleId')
  async patchSchedule(
    @Req() req: Request,
    @Param('scheduleId') scheduleId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = FeeSchedulePatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({
        code: 'VALIDATION_ERROR',
        message: 'Invalid fee schedule patch',
      });
    }
    try {
      const schedule = await this.connections.withTenantClient(record, (c) =>
        updateFeeSchedule(c, principal.accountId, scheduleId, {
          ...(parsed.data.name ? { name: parsed.data.name } : {}),
          ...(parsed.data.dueOn ? { dueOn: parsed.data.dueOn } : {}),
          ...(parsed.data.items ? { items: parsed.data.items } : {}),
        }),
      );
      return { tenantId: principal.tenantId, schedule };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('fees/schedules/:scheduleId/activate')
  @HttpCode(200)
  async activate(
    @Req() req: Request,
    @Param('scheduleId') scheduleId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const schedule = await this.connections.withTenantClient(record, (c) =>
        setFeeScheduleStatus(c, principal.accountId, scheduleId, 'active'),
      );
      return { tenantId: principal.tenantId, schedule };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('fees/schedules/:scheduleId/deactivate')
  @HttpCode(200)
  async deactivate(
    @Req() req: Request,
    @Param('scheduleId') scheduleId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const schedule = await this.connections.withTenantClient(record, (c) =>
        setFeeScheduleStatus(c, principal.accountId, scheduleId, 'inactive'),
      );
      return { tenantId: principal.tenantId, schedule };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('fees/hub')
  async accountsHub(
    @Req() req: Request,
    @Query('academicYearId') academicYearId: string,
    @Query('academicTermId') academicTermId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = LedgerTermQuerySchema.safeParse({ academicYearId, academicTermId });
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'year and term required' });
    }
    try {
      const hub = await this.connections.withTenantClient(record, (c) =>
        getAccountsHub(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, hub };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('fees/invoices')
  async invoices(
    @Req() req: Request,
    @Query('studentId') studentId: string | undefined,
    @Query('feeScheduleId') feeScheduleId: string | undefined,
    @Query('academicTermId') academicTermId: string | undefined,
    @Query('classGroupId') classGroupId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const invoices = await this.connections.withTenantClient(record, (c) =>
        listInvoices(c, principal.accountId, {
          ...(studentId ? { studentId } : {}),
          ...(feeScheduleId ? { feeScheduleId } : {}),
          ...(academicTermId ? { academicTermId } : {}),
          ...(classGroupId ? { classGroupId } : {}),
        }),
      );
      return { tenantId: principal.tenantId, invoices };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('fees/students/:studentId/accounts')
  async studentAccounts(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const accounts = await this.connections.withTenantClient(record, (c) =>
        listStudentFeeAccounts(c, principal.accountId, studentId),
      );
      return { tenantId: principal.tenantId, ...accounts };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('fees/invoices/:invoiceId/promise')
  @HttpCode(200)
  async promisePay(
    @Req() req: Request,
    @Param('invoiceId') invoiceId: string,
    @Body() body: { promisedPayOn?: string | null; promisedNote?: string | null },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const invoice = await this.connections.withTenantClient(record, (c) =>
        setInvoicePaymentPromise(c, principal.accountId, invoiceId, {
          promisedPayOn: body.promisedPayOn ?? null,
          ...(body.promisedNote !== undefined ? { promisedNote: body.promisedNote } : {}),
        }),
      );
      return { tenantId: principal.tenantId, invoice };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('fees/invoices/:invoiceId/transport')
  @HttpCode(200)
  async setTransport(
    @Req() req: Request,
    @Param('invoiceId') invoiceId: string,
    @Body() body: { usesSchoolTransport?: boolean },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    if (typeof body.usesSchoolTransport !== 'boolean') {
      throw new ForbiddenException({
        code: 'VALIDATION_ERROR',
        message: 'usesSchoolTransport boolean required',
      });
    }
    try {
      const invoice = await this.connections.withTenantClient(record, (c) =>
        setInvoiceSchoolTransport(
          c,
          principal.accountId,
          invoiceId,
          body.usesSchoolTransport as boolean,
        ),
      );
      return { tenantId: principal.tenantId, invoice };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('fees/invoices')
  @HttpCode(201)
  async generate(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = InvoiceGenerateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({
        code: 'VALIDATION_ERROR',
        message: 'Invalid invoice request',
      });
    }
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        generateInvoices(c, principal.accountId, {
          feeScheduleId: parsed.data.feeScheduleId,
          ...(parsed.data.studentIds ? { studentIds: parsed.data.studentIds } : {}),
          ...(parsed.data.discounts ? { discounts: parsed.data.discounts } : {}),
        }),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('fees/invoices/:invoiceId')
  async getInv(
    @Req() req: Request,
    @Param('invoiceId') invoiceId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const invoice = await this.connections.withTenantClient(record, (c) =>
        getInvoice(c, principal.accountId, invoiceId),
      );
      return { tenantId: principal.tenantId, invoice };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('fees/invoices/:invoiceId/paystack-checkout')
  @HttpCode(201)
  async paystackCheckout(
    @Req() req: Request,
    @Param('invoiceId') invoiceId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const checkout = await this.connections.withTenantClient(record, (c) =>
        startStaffFeeCheckout(this.controlPool, c, {
          tenantId: principal.tenantId,
          accountId: principal.accountId,
          invoiceId,
          email: principal.email,
        }),
      );
      return { tenantId: principal.tenantId, checkout };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('fees/invoices/:invoiceId/void')
  @HttpCode(200)
  async voidInv(
    @Req() req: Request,
    @Param('invoiceId') invoiceId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = InvoiceVoidSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid void payload' });
    }
    try {
      const invoice = await this.connections.withTenantClient(record, (c) =>
        voidInvoice(c, principal.accountId, invoiceId, parsed.data.reason),
      );
      return { tenantId: principal.tenantId, invoice };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('payments')
  async payments(
    @Req() req: Request,
    @Query('studentId') studentId: string | undefined,
    @Query('invoiceId') invoiceId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const payments = await this.connections.withTenantClient(record, (c) =>
        listPayments(c, principal.accountId, {
          ...(studentId ? { studentId } : {}),
          ...(invoiceId ? { invoiceId } : {}),
        }),
      );
      return { tenantId: principal.tenantId, payments };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('payments')
  @HttpCode(201)
  async postPayment(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PaymentCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid payment' });
    }
    try {
      const payment = await this.connections.withTenantClient(record, (c) =>
        recordManualPayment(c, principal.accountId, {
          studentId: parsed.data.studentId,
          amountKobo: parsed.data.amountKobo,
          method: parsed.data.method,
          paidOn: parsed.data.paidOn,
          idempotencyKey: parsed.data.idempotencyKey,
          allocations: parsed.data.allocations,
          ...(parsed.data.referenceText != null
            ? { referenceText: parsed.data.referenceText }
            : {}),
        }),
      );
      await auditAndAlertSchoolSecurity({
        controlPool: this.controlPool,
        connections: this.connections,
        tenant: record,
        action: 'security.finance_payment_recorded',
        summary: `Manual fee payment recorded (${payment.id})`,
        actorAccountId: principal.accountId,
        actorEmail: principal.email,
      });
      return { tenantId: principal.tenantId, payment };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('payments/:paymentId/receipt.pdf')
  async receiptPdf(
    @Req() req: Request,
    @Res() res: Response,
    @Param('paymentId') paymentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const file = await this.connections.withTenantClient(record, (c) =>
        downloadPaymentReceiptPdf(c, principal.accountId, paymentId),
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

  @Get('payments/:paymentId')
  async getPay(
    @Req() req: Request,
    @Param('paymentId') paymentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const payment = await this.connections.withTenantClient(record, (c) =>
        getPayment(c, principal.accountId, paymentId),
      );
      return { tenantId: principal.tenantId, payment };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('payments/:paymentId/reverse')
  @HttpCode(200)
  async reverse(
    @Req() req: Request,
    @Param('paymentId') paymentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PaymentReverseSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({
        code: 'VALIDATION_ERROR',
        message: 'Invalid reverse payload',
      });
    }
    try {
      const payment = await this.connections.withTenantClient(record, (c) =>
        reversePayment(c, principal.accountId, paymentId, parsed.data.reason),
      );
      return { tenantId: principal.tenantId, payment };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('payments/:paymentId/refunds')
  @HttpCode(201)
  async refund(
    @Req() req: Request,
    @Param('paymentId') paymentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PaymentRefundSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({
        code: 'VALIDATION_ERROR',
        message: 'Invalid refund payload',
      });
    }
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        recordPaymentRefund(c, principal.accountId, paymentId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
