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
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  CatalogGenerateSchema,
  CatalogPreviewSchema,
  ChargeCreateSchema,
  DiscountRuleCreateSchema,
  ExpenseCategoryCreateSchema,
  ExpenseCreateSchema,
  FeeCatalogItemCreateSchema,
  FeeCategoryCreateSchema,
  FinanceHoldCreateSchema,
  LedgerChargeQuerySchema,
  LedgerTermIdSchema,
  LedgerTermQuerySchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  clearFinanceHold,
  createCatalogItem,
  cancelCharge,
  createCharge,
  approveDiscountRule,
  applyDiscountRule,
  deactivateDiscountRule,
  approveExpense,
  buildExpenseCsv,
  createDiscountRule,
  createExpense,
  createExpenseCategory,
  createFeeCategory,
  createManualFinanceHold,
  generateFromCatalog,
  previewCatalogGeneration,
  getAccountsHub,
  getLedgerJournal,
  listCatalogItems,
  listLedgerJournals,
  listCharges,
  listDebtors,
  listDiscountRules,
  listExpenseCategories,
  listExpenses,
  listFeeCategories,
  rebuildDebtorRiskSnapshots,
  sendBatchReminders,
} from '@myskolos/db';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import type { Pool } from 'pg';
import { dispatchTransactionalEmail } from './email-dispatch.js';
import { dispatchWhatsAppOutbox } from './whatsapp-dispatch.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { applyPrivateDownloadHeaders, rejectRangeRequests } from './transfer-security.js';

@Controller()
export class LedgerController {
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

  @Get('ledger/hub')
  async hub(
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

  @Get('ledger/categories')
  async categories(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const categories = await this.connections.withTenantClient(record, (c) =>
        listFeeCategories(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, categories };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/categories')
  @HttpCode(201)
  async createCategory(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = FeeCategoryCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid category' });
    }
    try {
      const category = await this.connections.withTenantClient(record, (c) =>
        createFeeCategory(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, category };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('ledger/categories/:categoryId/items')
  async items(
    @Req() req: Request,
    @Param('categoryId') categoryId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const items = await this.connections.withTenantClient(record, (c) =>
        listCatalogItems(c, principal.accountId, categoryId),
      );
      return { tenantId: principal.tenantId, items };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/catalog-items')
  @HttpCode(201)
  async createItem(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = FeeCatalogItemCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid catalog item' });
    }
    try {
      const item = await this.connections.withTenantClient(record, (c) =>
        createCatalogItem(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, item };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/generate/preview')
  async previewGenerate(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = CatalogPreviewSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid preview request' });
    }
    try {
      const preview = await this.connections.withTenantClient(record, (c) =>
        previewCatalogGeneration(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, preview };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/generate')
  @HttpCode(201)
  async generate(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = CatalogGenerateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid generate request' });
    }
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        generateFromCatalog(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('ledger/charges')
  async charges(
    @Req() req: Request,
    @Query('academicTermId') academicTermId: string,
    @Query('classGroupId') classGroupId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = LedgerChargeQuerySchema.safeParse({ academicTermId, classGroupId });
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'term and class required' });
    }
    try {
      const charges = await this.connections.withTenantClient(record, (c) =>
        listCharges(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, charges };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/charges')
  @HttpCode(201)
  async createChargeRow(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = ChargeCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid charge' });
    }
    try {
      const charge = await this.connections.withTenantClient(record, (c) =>
        createCharge(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, charge };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/charges/:chargeId/cancel')
  @HttpCode(200)
  async cancelChargeRow(
    @Req() req: Request,
    @Param('chargeId') chargeId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const charge = await this.connections.withTenantClient(record, (c) =>
        cancelCharge(c, principal.accountId, chargeId),
      );
      return { tenantId: principal.tenantId, charge };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('ledger/discount-rules')
  async discountRules(
    @Req() req: Request,
    @Query('studentId') studentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const rules = await this.connections.withTenantClient(record, (c) =>
        listDiscountRules(c, principal.accountId, studentId),
      );
      return { tenantId: principal.tenantId, rules };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/discount-rules')
  @HttpCode(201)
  async createRule(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = DiscountRuleCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid discount rule' });
    }
    try {
      const rule = await this.connections.withTenantClient(record, (c) =>
        createDiscountRule(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, rule };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/discount-rules/:ruleId/approve')
  @HttpCode(200)
  async approveRule(
    @Req() req: Request,
    @Param('ruleId') ruleId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const rule = await this.connections.withTenantClient(record, (c) =>
        approveDiscountRule(c, principal.accountId, ruleId),
      );
      return { tenantId: principal.tenantId, rule };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/discount-rules/:ruleId/apply')
  @HttpCode(200)
  async applyRule(
    @Req() req: Request,
    @Param('ruleId') ruleId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const rule = await this.connections.withTenantClient(record, (c) =>
        applyDiscountRule(c, principal.accountId, ruleId),
      );
      return { tenantId: principal.tenantId, rule };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/discount-rules/:ruleId/deactivate')
  @HttpCode(200)
  async deactivateRule(
    @Req() req: Request,
    @Param('ruleId') ruleId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const rule = await this.connections.withTenantClient(record, (c) =>
        deactivateDiscountRule(c, principal.accountId, ruleId),
      );
      return { tenantId: principal.tenantId, rule };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('ledger/expense-categories')
  async expenseCategories(
    @Req() req: Request,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const categories = await this.connections.withTenantClient(record, (c) =>
        listExpenseCategories(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, categories };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/expense-categories')
  @HttpCode(201)
  async createExpCat(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = ExpenseCategoryCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid category' });
    }
    try {
      const category = await this.connections.withTenantClient(record, (c) =>
        createExpenseCategory(c, principal.accountId, parsed.data.name),
      );
      return { tenantId: principal.tenantId, category };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('ledger/expenses')
  async expenses(
    @Req() req: Request,
    @Query('categoryId') categoryId: string | undefined,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const expenses = await this.connections.withTenantClient(record, (c) =>
        listExpenses(c, principal.accountId, categoryId ? { categoryId } : undefined),
      );
      return { tenantId: principal.tenantId, expenses };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('ledger/expenses.csv')
  async expensesCsv(
    @Req() req: Request,
    @Res() res: Response,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    rejectRangeRequests(req);
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const expenses = await this.connections.withTenantClient(record, (c) =>
        listExpenses(c, principal.accountId),
      );
      applyPrivateDownloadHeaders(res, {
        contentType: 'text/csv; charset=utf-8',
        filename: `expenses-${new Date().toISOString().slice(0, 10)}.csv`,
      });
      res.status(200).send(buildExpenseCsv(expenses));
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/expenses')
  @HttpCode(201)
  async createExp(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = ExpenseCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid expense' });
    }
    try {
      const expense = await this.connections.withTenantClient(record, (c) =>
        createExpense(c, principal.accountId, parsed.data),
      );
      const emailStatuses: string[] = [];
      const waStatuses: string[] = [];
      for (const target of expense.notifyTargets) {
        try {
          const emailResult = await dispatchTransactionalEmail(this.controlPool, {
            to: target.email,
            subject: 'MySkolOS expense waiting for approval',
            text: [
              `Hello ${target.displayName.replace(/[\r\n]+/g, ' ')},`,
              '',
              expense.remindBody,
              '',
              'Open Accounts Hub → Expenses to approve.',
            ].join('\n'),
            purpose: 'expense_approval_reminder',
          });
          emailStatuses.push(emailResult.status);
        } catch {
          emailStatuses.push('failed');
        }
        if (target.phoneE164) {
          try {
            const waResult = await dispatchWhatsAppOutbox({
              toPhone: target.phoneE164,
              text: `MySkolOS: ${expense.remindBody}`,
              purpose: 'expense_approval_reminder',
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
      return {
        tenantId: principal.tenantId,
        expense: {
          id: expense.id,
          expenseNumber: expense.expenseNumber,
          status: expense.status,
          awaitingRole: expense.awaitingRole,
        },
        notifications: {
          inApp: expense.notifyTargets.length,
          email: emailStatuses,
          whatsapp: waStatuses,
        },
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/expenses/:expenseId/approve')
  @HttpCode(200)
  async approveExp(
    @Req() req: Request,
    @Param('expenseId') expenseId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const expense = await this.connections.withTenantClient(record, (c) =>
        approveExpense(c, principal.accountId, expenseId),
      );
      return { tenantId: principal.tenantId, expense };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('ledger/debtors')
  async debtors(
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
      const debtors = await this.connections.withTenantClient(record, (c) =>
        listDebtors(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, debtors };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/debtor-risk/rebuild')
  async rebuildRisk(
    @Req() req: Request,
    @Body() body: { academicTermId?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = LedgerTermIdSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'academicTermId required' });
    }
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        rebuildDebtorRiskSnapshots(c, principal.accountId, parsed.data.academicTermId),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/reminders/batch')
  async reminders(
    @Req() req: Request,
    @Body() body: { academicYearId?: string; academicTermId?: string },
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = LedgerTermQuerySchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'year and term required' });
    }
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        sendBatchReminders(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/holds')
  @HttpCode(201)
  async createHold(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = FinanceHoldCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid hold' });
    }
    try {
      const hold = await this.connections.withTenantClient(record, (c) =>
        createManualFinanceHold(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, hold };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('ledger/holds/:holdId/clear')
  async clearHold(
    @Req() req: Request,
    @Param('holdId') holdId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const hold = await this.connections.withTenantClient(record, (c) =>
        clearFinanceHold(c, principal.accountId, holdId),
      );
      return { tenantId: principal.tenantId, hold };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('ledger/journals')
  async journals(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const journals = await this.connections.withTenantClient(record, (c) =>
        listLedgerJournals(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, journals };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('ledger/journals/:journalId')
  async journalDetail(
    @Req() req: Request,
    @Param('journalId') journalId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const journal = await this.connections.withTenantClient(record, (c) =>
        getLedgerJournal(c, principal.accountId, journalId),
      );
      return { tenantId: principal.tenantId, journal };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
