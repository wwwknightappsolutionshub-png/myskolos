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
} from '@nestjs/common';
import type { Request } from 'express';
import {
  AccountingPeriodReopenSchema,
  CashbookCreateSchema,
  CashbookReviewSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  createCashbookReconciliation,
  createChartAccount,
  getChartAccount,
  listAccountingPeriods,
  listCashbookReconciliations,
  listChartOfAccounts,
  lockAccountingPeriod,
  patchChartAccount,
  reopenAccountingPeriod,
  reviewCashbookReconciliation,
  setChartAccountActive,
  submitCashbookReconciliation,
  trialBalanceForRange,
  trialBalanceForTerm,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';

@Controller('accounting')
export class AccountingController {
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

  private parseBody<T>(
    schema: { safeParse: (data: unknown) => { success: true; data: T } | { success: false } },
    body: unknown,
  ): T {
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      throw new TenantAccessError('VALIDATION_ERROR', 'Request body is invalid');
    }
    return parsed.data;
  }

  @Get('chart')
  async list(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const accounts = await this.connections.withTenantClient(record, (c) =>
        listChartOfAccounts(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, accounts };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('chart/:accountId')
  async getOne(
    @Req() req: Request,
    @Param('accountId') accountId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const account = await this.connections.withTenantClient(record, (c) =>
        getChartAccount(c, principal.accountId, accountId),
      );
      return { tenantId: principal.tenantId, account };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('chart')
  @HttpCode(201)
  async create(
    @Req() req: Request,
    @Body()
    body: { code?: string; name?: string; type?: string; parentId?: string | null },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const account = await this.connections.withTenantClient(record, (c) =>
        createChartAccount(c, principal.accountId, {
          code: String(body.code ?? ''),
          name: String(body.name ?? ''),
          type: String(body.type ?? ''),
          parentId: body.parentId ?? null,
        }),
      );
      return { tenantId: principal.tenantId, account };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('chart/:accountId')
  async patch(
    @Req() req: Request,
    @Param('accountId') accountId: string,
    @Body() body: { name?: string; parentId?: string | null; code?: unknown; type?: unknown },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const account = await this.connections.withTenantClient(record, (c) =>
        patchChartAccount(c, principal.accountId, accountId, body),
      );
      return { tenantId: principal.tenantId, account };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('chart/:accountId/deactivate')
  @HttpCode(200)
  async deactivate(
    @Req() req: Request,
    @Param('accountId') accountId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const account = await this.connections.withTenantClient(record, (c) =>
        setChartAccountActive(c, principal.accountId, accountId, false),
      );
      return { tenantId: principal.tenantId, account };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('chart/:accountId/activate')
  @HttpCode(200)
  async activate(
    @Req() req: Request,
    @Param('accountId') accountId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const account = await this.connections.withTenantClient(record, (c) =>
        setChartAccountActive(c, principal.accountId, accountId, true),
      );
      return { tenantId: principal.tenantId, account };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('periods')
  async periods(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const periods = await this.connections.withTenantClient(record, (c) =>
        listAccountingPeriods(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, periods };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('periods/:termId/lock')
  @HttpCode(200)
  async lockPeriod(
    @Req() req: Request,
    @Param('termId') termId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const period = await this.connections.withTenantClient(record, (c) =>
        lockAccountingPeriod(c, principal.accountId, termId),
      );
      return { tenantId: principal.tenantId, period };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('periods/:termId/reopen')
  @HttpCode(200)
  async reopenPeriod(
    @Req() req: Request,
    @Param('termId') termId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const parsed = this.parseBody(AccountingPeriodReopenSchema, body);
      const period = await this.connections.withTenantClient(record, (c) =>
        reopenAccountingPeriod(c, principal.accountId, termId, parsed.reason),
      );
      return { tenantId: principal.tenantId, period };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('trial-balance')
  async trialBalance(
    @Req() req: Request,
    @Query('academicTermId') academicTermId: string | undefined,
    @Query('fromOn') fromOn: string | undefined,
    @Query('toOn') toOn: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const trial = await this.connections.withTenantClient(record, (c) => {
        if (academicTermId) return trialBalanceForTerm(c, principal.accountId, academicTermId);
        return trialBalanceForRange(c, principal.accountId, String(fromOn ?? ''), String(toOn ?? ''));
      });
      return { tenantId: principal.tenantId, trial };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('cashbook')
  async listCashbook(
    @Req() req: Request,
    @Query('academicTermId') academicTermId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const rows = await this.connections.withTenantClient(record, (c) =>
        listCashbookReconciliations(c, principal.accountId, academicTermId),
      );
      return { tenantId: principal.tenantId, reconciliations: rows };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('cashbook')
  @HttpCode(201)
  async createCashbook(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const parsed = this.parseBody(CashbookCreateSchema, body);
      const reconciliation = await this.connections.withTenantClient(record, (c) =>
        createCashbookReconciliation(c, principal.accountId, {
          academicTermId: parsed.academicTermId,
          statementRef: parsed.statementRef,
          statementClosingKobo: parsed.statementClosingKobo,
          ...(parsed.accountCode ? { accountCode: parsed.accountCode } : {}),
        }),
      );
      return { tenantId: principal.tenantId, reconciliation };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('cashbook/:reconId/submit')
  @HttpCode(200)
  async submitCashbook(
    @Req() req: Request,
    @Param('reconId') reconId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const reconciliation = await this.connections.withTenantClient(record, (c) =>
        submitCashbookReconciliation(c, principal.accountId, reconId),
      );
      return { tenantId: principal.tenantId, reconciliation };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('cashbook/:reconId/review')
  @HttpCode(200)
  async reviewCashbook(
    @Req() req: Request,
    @Param('reconId') reconId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const parsed = this.parseBody(CashbookReviewSchema, body);
      const reconciliation = await this.connections.withTenantClient(record, (c) =>
        reviewCashbookReconciliation(c, principal.accountId, reconId, parsed.decision, parsed.reviewNote),
      );
      return { tenantId: principal.tenantId, reconciliation };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
