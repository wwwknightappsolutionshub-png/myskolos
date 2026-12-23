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
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AppEnv } from '@myskolos/contracts';
import {
  FamilyFeeCheckoutSchema,
  FamilyPinCheckoutSchema,
  PaystackSettingsUpsertSchema,
} from '@myskolos/contracts';
import type { Pool } from 'pg';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  createResultPinSale,
  assertPayrollAdmin,
  getPayrollRun,
  getPaystackSettings,
  getInvoice,
  getSubscriptionRecord,
  resolveSession,
  upsertPaystackSettings,
  writeCredentialAudit,
} from '@myskolos/db';
import { CONTROL_POOL, ENV, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { resolvePlatformSessionForRequest } from './platform-session-resolve.js';
import { emitSecurityEvent } from './security-events.js';
import { resolveRequestHost } from './host.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import {
  applyPaystackWebhook,
  initializePaystackCheckout,
  listPaystackOutbox,
  readPaystackOutboxMessage,
  startFamilyFeeCheckout,
} from './paystack-dispatch.js';
import { requireWebhookHeader } from './webhook-headers.js';
import {
  applyBachsWebhook,
  applyFlutterwaveWebhook,
  applyStripeWebhook,
  applyNombaWebhook,
  initializeOnlineCheckout,
} from './gateway-dispatch.js';

function mapPaystackErr(err: unknown): never {
  if (err instanceof TenantAccessError) {
    if (
      err.code === 'PAYSTACK_DISABLED' ||
      err.code === 'PAYSTACK_LIVE_INCOMPLETE' ||
      err.code === 'PAYSTACK_SECRET_REF_INVALID' ||
      err.code === 'PAYSTACK_SIGNATURE_INVALID' ||
      err.code === 'PAYSTACK_AMOUNT_MISMATCH' ||
      err.code === 'PAYSTACK_EVENT_INVALID' ||
      err.code === 'PAYSTACK_ADAPTER_INVALID' ||
      err.code === 'PAYSTACK_CHECKOUT_INVALID' ||
      err.code === 'PAYSTACK_OUTBOX_FORBIDDEN' ||
      err.code === 'PAYSTACK_OUTBOX_HMAC_WEAK' ||
      err.code === 'PAYSTACK_PAYOUT_IN_FLIGHT' ||
      err.code === 'PAYSTACK_RAW_BODY_REQUIRED' ||
      err.code === 'PAYMENT_GATEWAY_NOT_CONFIGURED' ||
      err.code === 'GATEWAY_CHECKOUT_NOT_IMPLEMENTED' ||
      err.code === 'BACHS_NOT_CONFIGURED' ||
      err.code === 'BACHS_SIGNATURE_INVALID' ||
      err.code === 'BACHS_AMOUNT_MISMATCH' ||
      err.code === 'BACHS_VERIFY_FAILED' ||
      err.code === 'BACHS_REFERENCE_MISMATCH' ||
      err.code === 'BACHS_CURRENCY_INVALID' ||
      err.code === 'FLUTTERWAVE_NOT_CONFIGURED' ||
      err.code === 'FLUTTERWAVE_SIGNATURE_INVALID' ||
      err.code === 'FLUTTERWAVE_AMOUNT_MISMATCH' ||
      err.code === 'FLUTTERWAVE_EVENT_INVALID' ||
      err.code === 'FLUTTERWAVE_VERIFY_FAILED' ||
      err.code === 'FLUTTERWAVE_REFERENCE_MISMATCH' ||
      err.code === 'STRIPE_NOT_CONFIGURED' ||
      err.code === 'STRIPE_SIGNATURE_INVALID' ||
      err.code === 'STRIPE_AMOUNT_MISMATCH' ||
      err.code === 'STRIPE_EVENT_INVALID' ||
      err.code === 'STRIPE_VERIFY_FAILED' ||
      err.code === 'NOMBA_NOT_CONFIGURED' ||
      err.code === 'NOMBA_SIGNATURE_INVALID' ||
      err.code === 'NOMBA_AMOUNT_MISMATCH' ||
      err.code === 'NOMBA_EVENT_INVALID' ||
      err.code === 'NOMBA_VERIFY_FAILED' ||
      err.code === 'INVOICE_NOT_PAYABLE' ||
      err.code === 'SUBSCRIPTION_STATUS_INVALID'
    ) {
      throw new BadRequestException({ code: err.code, message: err.message });
    }
    if (err.code.endsWith('_NOT_FOUND')) {
      throw new NotFoundException({ code: err.code, message: err.message });
    }
    throw new ForbiddenException({ code: err.code, message: err.message });
  }
  throw err;
}

type RawReq = Request & { rawBody?: Buffer };

@Controller()
export class PaystackController {
  constructor(
    @Inject(ENV) private readonly env: AppEnv,
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
    @Inject(SCHOOL_SESSION) private readonly sessions: SchoolSessionService,
  ) {}

  private rejectLegacyHeader(req: Request): void {
    if (req.headers['x-platform-session']) {
      throw new ForbiddenException({ code: 'PLATFORM_HEADER_AUTH_DISABLED' });
    }
  }

  private async requireFullPlatformSession(req: Request): Promise<{ accountId: string; email?: string }> {
    this.rejectLegacyHeader(req);
    const token = req.cookies?.[this.env.PLATFORM_SESSION_COOKIE_NAME] as string | undefined;
    if (!token) throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    const session = await resolvePlatformSessionForRequest(this.controlPool, token, this.env);
    if (!session || session.authLevel !== 'full') {
      throw new UnauthorizedException({ code: 'PLATFORM_AUTH_REQUIRED' });
    }
    return { accountId: session.accountId };
  }

  private async credentialSession(req: Request, forwardedHost: string | undefined, action: string) {
    try {
      await this.assertNotSchoolSession(req, forwardedHost);
      return await this.requireFullPlatformSession(req);
    } catch (err) {
      let code = 'CREDENTIAL_ACCESS_DENIED';
      if (err instanceof UnauthorizedException || err instanceof ForbiddenException) {
        const body = err.getResponse();
        if (body && typeof body === 'object' && 'code' in body && typeof body.code === 'string') {
          code = body.code;
        }
      }
      try {
        await writeCredentialAudit(this.controlPool, {
          actorId: null,
          action,
          outcome: 'denied',
          target: action,
          code,
        });
      } catch {
        emitSecurityEvent('authz_denied', { code: 'CREDENTIAL_AUDIT_FAILED' });
      }
      throw err;
    }
  }

  private async assertNotSchoolSession(req: Request, forwardedHost?: string): Promise<void> {
    const token = req.cookies?.[this.env.SESSION_COOKIE_NAME] as string | undefined;
    if (!token) return;
    try {
      const host = resolveRequestHost(req, forwardedHost, {
        trustedHostSuffix: this.env.TRUSTED_HOST_SUFFIX,
      });
      const tenant = await this.registry.resolveActiveByHost(host);
      const session = await this.connections.withTenantClient(tenant, (client) =>
        resolveSession(client, token),
      );
      if (session) {
        throw new ForbiddenException({ code: 'SCHOOL_SESSION_FORBIDDEN' });
      }
    } catch (err) {
      if (err instanceof ForbiddenException) throw err;
      if (err instanceof TenantAccessError) {
        const unknownHost =
          err.code === 'TENANT_UNKNOWN' ||
          err.code === 'TENANT_NOT_FOUND' ||
          err.code === 'HOST_UNKNOWN' ||
          err.code === 'TENANT_INACTIVE';
        if (unknownHost) return;
      }
      throw new ForbiddenException({ code: 'SCHOOL_SESSION_CHECK_FAILED' });
    }
  }

  private async schoolTenant(req: Request, forwardedHost?: string) {
    const principal = await this.sessions.requirePrincipal(req, forwardedHost);
    const record = await this.registry.resolveActiveByHost(principal.tenantHost);
    if (record.id !== principal.tenantId) {
      throw new ForbiddenException({ code: 'TENANT_MISMATCH' });
    }
    return { principal, record };
  }

  @Get('platform/paystack-settings')
  async getSettings(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    await this.credentialSession(req, forwardedHost, 'platform.paystack.settings.read');
    return getPaystackSettings(this.controlPool);
  }

  @Post('platform/paystack-settings')
  @HttpCode(200)
  async putSettings(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const principal = await this.credentialSession(req, forwardedHost, 'platform.paystack.settings.update');
    const parsed = PaystackSettingsUpsertSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'PAYSTACK_SETTINGS_INVALID', issues: parsed.error.issues });
    }
    try {
      return await upsertPaystackSettings(this.controlPool, {
        actorId: principal.accountId,
        adapter: parsed.data.adapter,
        secretRef: parsed.data.secretRef,
        webhookSecretRef: parsed.data.webhookSecretRef,
        publicKeyRef: parsed.data.publicKeyRef,
      });
    } catch (err) {
      mapPaystackErr(err);
    }
  }

  @Get('platform/paystack-outbox')
  async listOutbox(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    return listPaystackOutbox();
  }

  @Get('platform/paystack-outbox/message')
  async getOutboxMessage(
    @Req() req: Request,
    @Query('id') id: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    await this.requireFullPlatformSession(req);
    const opened = readPaystackOutboxMessage(id ?? '');
    if (opened.status === 'invalid') {
      throw new BadRequestException({ code: 'PAYSTACK_OUTBOX_ID_INVALID' });
    }
    if (opened.status === 'not_found') {
      throw new NotFoundException({ code: 'PAYSTACK_OUTBOX_NOT_FOUND' });
    }
    return opened.item;
  }

  @Post('portal/children/:studentId/fee-checkout')
  @HttpCode(201)
  async familyFeeCheckout(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.schoolTenant(req, forwardedHost);
    const parsed = FamilyFeeCheckoutSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'invoiceId required' });
    }
    try {
      const host = resolveRequestHost(req, forwardedHost);
      const scheme = this.env.HTTPS_TRUSTED_PROXY === '1' ? 'https' : 'http';
      const origin = `${scheme}://${host}`;
      const checkout = await this.connections.withTenantClient(record, (c) =>
        startFamilyFeeCheckout(this.controlPool, c, {
          tenantId: principal.tenantId,
          accountId: principal.accountId,
          studentId,
          invoiceId: parsed.data.invoiceId,
          email: principal.email,
          successUrl: `${origin}/app/portal?checkout=success`,
          cancelUrl: `${origin}/app/portal?checkout=cancel`,
        }),
      );
      return { tenantId: principal.tenantId, checkout };
    } catch (err) {
      mapPaystackErr(err);
    }
  }

  @Post('portal/children/:studentId/pin-checkout')
  @HttpCode(201)
  async familyPinCheckout(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.schoolTenant(req, forwardedHost);
    const parsed = FamilyPinCheckoutSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Invalid PIN checkout' });
    }
    try {
      const checkout = await this.connections.withTenantClient(record, async (c) => {
        const sale = await createResultPinSale(c, principal.accountId, {
          studentId,
          academicTermId: parsed.data.academicTermId,
          quantity: parsed.data.quantity,
          unitPriceKobo: 1,
          guardianCheckout: true,
        });
        const invoice = await getInvoice(c, principal.accountId, sale.invoiceId, 'guardian_pin_checkout');
        const host = resolveRequestHost(req, forwardedHost);
        const scheme = this.env.HTTPS_TRUSTED_PROXY === '1' ? 'https' : 'http';
        const origin = `${scheme}://${host}`;
        return initializeOnlineCheckout(
          this.controlPool,
          {
            tenantId: principal.tenantId,
            kind: 'pin_sale',
            amountKobo: invoice.outstandingKobo,
            email: principal.email,
            schoolInvoiceId: sale.invoiceId,
            schoolStudentId: studentId,
            schoolPinSaleId: sale.id,
            initiatedBySchoolAccountId: principal.accountId,
            successUrl: `${origin}/app/portal?checkout=success`,
            cancelUrl: `${origin}/app/portal?checkout=cancel`,
          },
          c,
        );
      });
      return { tenantId: principal.tenantId, checkout };
    } catch (err) {
      mapPaystackErr(err);
    }
  }

  @Post('payroll/runs/:runId/paystack-payout')
  @HttpCode(201)
  async payrollPayout(
    @Req() req: Request,
    @Param('runId') runId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.schoolTenant(req, forwardedHost);
    try {
      const checkout = await this.connections.withTenantClient(record, async (c) => {
        await assertPayrollAdmin(c, principal.accountId);
        const detail = await getPayrollRun(c, principal.accountId, runId);
        if (detail.run.status !== 'approved') {
          throw new TenantAccessError('PAYROLL_NOT_APPROVED', 'only an approved payroll run can start a payout');
        }
        if (detail.run.netKobo <= 0) {
          throw new TenantAccessError('MONEY_INVALID', 'approved net pay must be positive');
        }
        return initializePaystackCheckout(
          this.controlPool,
          {
            tenantId: principal.tenantId,
            kind: 'payroll_payout',
            amountKobo: detail.run.netKobo,
            email: principal.email,
            schoolPayrollRunId: runId,
            initiatedBySchoolAccountId: principal.accountId,
          },
          c,
        );
      });
      return { tenantId: principal.tenantId, checkout };
    } catch (err) {
      mapPaystackErr(err);
    }
  }

  @Post('platform/cc/subscriptions/:id/paystack-checkout')
  @HttpCode(201)
  async saasCheckout(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    await this.assertNotSchoolSession(req, forwardedHost);
    const principal = await this.requireFullPlatformSession(req);
    try {
      const sub = await getSubscriptionRecord(this.controlPool, id);
      if (sub.amountMinor <= 0) {
        throw new TenantAccessError('MONEY_INVALID', 'subscription amount must be positive');
      }
      if (sub.status === 'paid_paystack' || sub.status === 'paid_manual' || sub.status === 'void') {
        throw new TenantAccessError('SUBSCRIPTION_STATUS_INVALID', 'subscription is not payable');
      }
      const host = resolveRequestHost(req, forwardedHost);
      const scheme = this.env.HTTPS_TRUSTED_PROXY === '1' ? 'https' : 'http';
      const origin = `${scheme}://${host}`;
      const checkout = await initializeOnlineCheckout(this.controlPool, {
        tenantId: sub.tenantId,
        kind: 'saas_subscription',
        amountKobo: sub.amountMinor,
        email: `billing+${sub.tenantSlug}@myskolos.invalid`,
        saasSubscriptionId: sub.id,
        initiatedByPlatformAccountId: principal.accountId,
        successUrl: `${origin}/platform/billing?checkout=success`,
        cancelUrl: `${origin}/platform/billing?checkout=cancel`,
      });
      return { checkout, note: 'SaaS ledger only — never posted to a school fee invoice' };
    } catch (err) {
      mapPaystackErr(err);
    }
  }

  @Post('paystack/webhook')
  @HttpCode(200)
  async webhook(@Req() req: RawReq) {
    if (!req.rawBody || req.rawBody.length === 0) {
      throw new BadRequestException({ code: 'PAYSTACK_RAW_BODY_REQUIRED' });
    }
    const raw = req.rawBody.toString('utf8');
    const sig = requireWebhookHeader(req.headers['x-paystack-signature'], 'PAYSTACK_SIGNATURE_REQUIRED');
    try {
      return await applyPaystackWebhook({
        controlPool: this.controlPool,
        registry: this.registry,
        connections: this.connections,
        rawBody: raw,
        signature: sig,
      });
    } catch (err) {
      mapPaystackErr(err);
    }
  }

  @Post('stripe/webhook')
  @HttpCode(200)
  async stripeWebhook(@Req() req: RawReq) {
    if (!req.rawBody || req.rawBody.length === 0) {
      throw new BadRequestException({ code: 'STRIPE_RAW_BODY_REQUIRED' });
    }
    const raw = req.rawBody.toString('utf8');
    const signatureHeader = requireWebhookHeader(req.headers['stripe-signature'], 'STRIPE_SIGNATURE_REQUIRED');
    try {
      return await applyStripeWebhook(this.controlPool, this.connections, this.registry, {
        rawBody: raw,
        signatureHeader,
      });
    } catch (err) {
      mapPaystackErr(err);
    }
  }

  @Post('nomba/webhook')
  @HttpCode(200)
  async nombaWebhook(@Req() req: RawReq) {
    if (!req.rawBody || req.rawBody.length === 0) {
      throw new BadRequestException({ code: 'NOMBA_RAW_BODY_REQUIRED' });
    }
    const raw = req.rawBody.toString('utf8');
    const nombaSignature = requireWebhookHeader(req.headers['nomba-signature'], 'NOMBA_SIGNATURE_REQUIRED');
    const nombaTimestamp = requireWebhookHeader(req.headers['nomba-timestamp'], 'NOMBA_TIMESTAMP_REQUIRED');
    try {
      return await applyNombaWebhook(this.controlPool, this.connections, this.registry, {
        rawBody: raw,
        nombaSignature,
        nombaTimestamp,
      });
    } catch (err) {
      mapPaystackErr(err);
    }
  }

  @Post('flutterwave/webhook')
  @HttpCode(200)
  async flutterwaveWebhook(@Req() req: RawReq) {
    if (!req.rawBody || req.rawBody.length === 0) {
      throw new BadRequestException({ code: 'FLUTTERWAVE_RAW_BODY_REQUIRED' });
    }
    const raw = req.rawBody.toString('utf8');
    const verifHash = requireWebhookHeader(req.headers['verif-hash'], 'FLUTTERWAVE_VERIF_HASH_REQUIRED');
    try {
      return await applyFlutterwaveWebhook(this.controlPool, this.connections, this.registry, {
        rawBody: raw,
        verifHash,
      });
    } catch (err) {
      mapPaystackErr(err);
    }
  }

  @Post('bachs/webhook')
  @HttpCode(200)
  async bachsWebhook(@Req() req: RawReq) {
    if (!req.rawBody || req.rawBody.length === 0) {
      throw new BadRequestException({ code: 'BACHS_RAW_BODY_REQUIRED' });
    }
    const raw = req.rawBody.toString('utf8');
    const signatureV2 = requireWebhookHeader(
      req.headers['x-bachs-signature-v2'],
      'BACHS_SIGNATURE_REQUIRED',
    );
    const timestamp = requireWebhookHeader(req.headers['x-bachs-timestamp'], 'BACHS_TIMESTAMP_REQUIRED');
    try {
      return await applyBachsWebhook(this.controlPool, this.connections, this.registry, {
        rawBody: raw,
        signatureV2,
        timestamp,
      });
    } catch (err) {
      mapPaystackErr(err);
    }
  }
}
