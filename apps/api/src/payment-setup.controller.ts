import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Pool } from 'pg';
import {
  PaymentSetupBankSchema,
  PaymentSetupRequestSchema,
  PaystackConnectionSchema,
  BachsSchoolConnectorSchema,
  FlutterwaveSchoolConnectorSchema,
  StripeSchoolConnectorSchema,
  NombaSchoolConnectorSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  getSchoolProfile,
  savePaystackConnection,
  saveBachsSchoolConnector,
  saveFlutterwaveSchoolConnector,
  saveStripeSchoolConnector,
  saveNombaSchoolConnector,
  saveSchoolBankDetails,
  submitSchoolPaymentSetupRequest,
} from '@myskolos/db';
import { schoolPaymentSetupForApi } from './payment-gateway-registry.js';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { dispatchTransactionalEmail } from './email-dispatch.js';
import { dispatchWhatsAppOutbox } from './whatsapp-dispatch.js';

@Controller('school/payment-setup')
export class PaymentSetupController {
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
      if (err.code === 'PAYMENT_SETUP_NOT_FOUND') {
        throw new NotFoundException({ code: err.code, message: err.message });
      }
      if (err.code === 'VALIDATION_ERROR') {
        throw new BadRequestException({ code: err.code, message: err.message });
      }
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get()
  async get(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const setup = await this.connections.withTenantClient(record, (client) =>
        schoolPaymentSetupForApi(this.controlPool, client, principal.accountId),
      );
      return { tenantId: principal.tenantId, setup };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('bank')
  @HttpCode(200)
  async saveBank(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PaymentSetupBankSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Invalid bank details' });
    }
    try {
      const setup = await this.connections.withTenantClient(record, async (client) => {
        await saveSchoolBankDetails(client, principal.accountId, {
          bankName: parsed.data.bankName,
          accountName: parsed.data.accountName,
          accountNumber: parsed.data.accountNumber.replace(/\D/g, '').slice(0, 10),
          showToParents: Boolean(parsed.data.showToParents),
        });
        return schoolPaymentSetupForApi(this.controlPool, client, principal.accountId);
      });
      return { tenantId: principal.tenantId, setup };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('stripe')
  @HttpCode(200)
  async saveStripe(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = StripeSchoolConnectorSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Invalid Stripe connector' });
    }
    try {
      const setup = await this.connections.withTenantClient(record, async (client) => {
        await saveStripeSchoolConnector(client, principal.accountId, parsed.data);
        return schoolPaymentSetupForApi(this.controlPool, client, principal.accountId);
      });
      return { tenantId: principal.tenantId, setup };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('nomba')
  @HttpCode(200)
  async saveNomba(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = NombaSchoolConnectorSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Invalid Nomba connector' });
    }
    try {
      const setup = await this.connections.withTenantClient(record, async (client) => {
        await saveNombaSchoolConnector(client, principal.accountId, parsed.data);
        return schoolPaymentSetupForApi(this.controlPool, client, principal.accountId);
      });
      return { tenantId: principal.tenantId, setup };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('flutterwave')
  @HttpCode(200)
  async saveFlutterwave(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = FlutterwaveSchoolConnectorSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Invalid Flutterwave connector',
      });
    }
    try {
      const setup = await this.connections.withTenantClient(record, async (client) => {
        await saveFlutterwaveSchoolConnector(client, principal.accountId, parsed.data);
        return schoolPaymentSetupForApi(this.controlPool, client, principal.accountId);
      });
      return { tenantId: principal.tenantId, setup };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('bachs')
  @HttpCode(200)
  async saveBachs(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = BachsSchoolConnectorSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Invalid Bachs connector' });
    }
    try {
      const setup = await this.connections.withTenantClient(record, async (client) => {
        await saveBachsSchoolConnector(client, principal.accountId, parsed.data);
        return schoolPaymentSetupForApi(this.controlPool, client, principal.accountId);
      });
      return { tenantId: principal.tenantId, setup };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Put('paystack')
  @HttpCode(200)
  async savePaystack(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PaystackConnectionSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Invalid Paystack details' });
    }
    try {
      const setup = await this.connections.withTenantClient(record, async (client) => {
        await savePaystackConnection(client, principal.accountId, {
          ...(parsed.data.paystackSubaccountCode !== undefined
            ? { paystackSubaccountCode: parsed.data.paystackSubaccountCode }
            : {}),
          ...(parsed.data.acceptPaystack !== undefined
            ? { acceptPaystack: parsed.data.acceptPaystack }
            : {}),
        });
        return schoolPaymentSetupForApi(this.controlPool, client, principal.accountId);
      });
      return { tenantId: principal.tenantId, setup };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('request')
  @HttpCode(200)
  async submitRequest(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = PaymentSetupRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Invalid Paystack setup request',
      });
    }
    try {
      const setup = await this.connections.withTenantClient(record, async (client) => {
        const existing = await schoolPaymentSetupForApi(
          this.controlPool,
          client,
          principal.accountId,
        );
        const profile = await getSchoolProfile(client);
        const bankName = parsed.data.bankName?.trim() || existing.bankName;
        const accountName = parsed.data.accountName?.trim() || existing.accountName;
        const accountNumber = (parsed.data.accountNumber || existing.accountNumber || '').replace(
          /\D/g,
          '',
        );
        if (!bankName || !accountName || !accountNumber) {
          throw new TenantAccessError(
            'VALIDATION_ERROR',
            'Save bank transfer details before sending the Paystack request',
          );
        }
        await submitSchoolPaymentSetupRequest(
          client,
          this.controlPool,
          principal.accountId,
          {
          tenantId: record.id,
          tenantSlug: record.slug,
          schoolName: profile?.displayName || record.displayName,
          submittedByEmail: principal.email,
          bankName,
          accountName,
          accountNumber,
          showToParents:
            parsed.data.showToParents === undefined
              ? existing.showToParents
              : Boolean(parsed.data.showToParents),
          businessName: parsed.data.businessName,
          requestBank: parsed.data.requestBank,
          requestAccountNumber: parsed.data.requestAccountNumber.replace(/\D/g, '').slice(0, 10),
          requestAccountName: parsed.data.requestAccountName,
          financeContact: parsed.data.financeContact,
          contactEmail: parsed.data.contactEmail.trim().toLowerCase(),
          contactPhone: parsed.data.contactPhone.trim(),
          },
        );
        return schoolPaymentSetupForApi(this.controlPool, client, principal.accountId);
      });

      const emailTo = principal.email.trim();
      const emailResult = await dispatchTransactionalEmail(this.controlPool, {
        to: emailTo,
        subject: 'MySkolOS payment setup request received',
        text: [
          `Hello ${principal.displayName},`,
          '',
          `We received the bank details and Paystack setup request for ${record.displayName}.`,
          'The platform provider will act on this request. Card collection stays disabled until they complete assisted setup.',
          '',
          `Status: ${setup.connectionLabel}.`,
          'You can review the submitted details under Payments in your school app.',
        ].join('\n'),
        purpose: 'payment_setup_submitted',
      });
      const waResult = await dispatchWhatsAppOutbox({
        toPhone: setup.contactPhone ?? '',
        text: [
          `MySkolOS: payment setup request submitted for ${record.displayName}.`,
          setup.connectionLabel + '.',
          'The platform provider has received your bank details.',
        ].join(' '),
        purpose: 'payment_setup_submitted',
        tenantId: principal.tenantId,
        controlPool: this.controlPool,
      });

      return {
        tenantId: principal.tenantId,
        setup,
        notifications: {
          email: emailResult.status,
          whatsapp: waResult.status,
        },
      };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
