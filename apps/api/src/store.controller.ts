import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  InternalServerErrorException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  StoreAssetAllocateSchema,
  StoreAssetCreateSchema,
  StoreAssetDisposeSchema,
  StoreAssetPatchSchema,
  StoreCategoryCreateSchema,
  StoreCountLinesPatchSchema,
  StoreIssueSchema,
  StoreItemCreateSchema,
  StoreItemPatchSchema,
  StoreReceiveSchema,
  StoreReturnSchema,
  StoreSellSchema,
  StoreSettingsPatchSchema,
  StoreSizeCreateSchema,
  StoreSizePatchSchema,
  StoreWriteOffSchema,
  StoreLocationCreateSchema,
  StoreRequisitionCreateSchema,
  StorePackCreateSchema,
  StorePackIssueSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  addStoreSize,
  approveStockCount,
  allocateStoreAsset,
  createStoreAsset,
  disposeStoreAsset,
  getStoreAsset,
  patchStoreAsset,
  createStoreCategory,
  createStoreItem,
  exportStoreAssets,
  exportStoreMovements,
  exportStoreStock,
  getStockCount,
  getStoreItem,
  issueStoreStock,
  listStockCounts,
  listStoreAssets,
  listStoreDepartments,
  listStoreItems,
  listStorePriceList,
  patchStockCountLines,
  patchStoreItem,
  patchStoreSettings,
  patchStoreSize,
  receiveStoreStock,
  returnStoreStock,
  searchStoreStaff,
  searchStoreStudents,
  sellStoreStock,
  startStockCount,
  stopStoreItem,
  storeContext,
  storeReports,
  submitStockCount,
  writeOffStoreStock,
  listStoreLocations,
  createStoreLocation,
  listStoreRequisitions,
  createStoreRequisition,
  denyStoreRequisition,
  packStoreRequisition,
  listStorePacks,
  createStorePack,
  issueStorePack,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { RequireSchoolSessionGuard } from './school-auth.guard.js';
import { createLogger } from '@myskolos/observability';
import { applyPrivateDownloadHeaders, rejectRangeRequests } from './transfer-security.js';

const log = createLogger('store');

@Controller('store')
@UseGuards(RequireSchoolSessionGuard)
export class StoreController {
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
    const pgCode =
      err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
    log.error({ err, pgCode }, 'store_request_failed');
    if (pgCode === '42P01') {
      throw new InternalServerErrorException({
        code: 'STORE_SCHEMA_MISSING',
        message: 'Store is not installed on this school database. Apply school migrations, then retry.',
      });
    }
    throw new InternalServerErrorException({
      code: 'STORE_UNAVAILABLE',
      message: 'Unable to complete this store request',
    });
  }

  @Get('context')
  async context(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const ctx = await this.connections.withTenantClient(record, (c) =>
        storeContext(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...ctx };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('settings')
  async settings(@Req() req: Request, @Body() body: unknown, @Headers('x-forwarded-host') host?: string) {
    const parsed = StoreSettingsPatchSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid settings' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const ctx = await this.connections.withTenantClient(record, (c) =>
        patchStoreSettings(c, principal.accountId, parsed.data.parentPriceList),
      );
      return { tenantId: principal.tenantId, ...ctx };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('categories')
  @HttpCode(201)
  async addCategory(@Req() req: Request, @Body() body: unknown, @Headers('x-forwarded-host') host?: string) {
    const parsed = StoreCategoryCreateSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid category' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const category = await this.connections.withTenantClient(record, (c) =>
        createStoreCategory(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, category };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('price-list')
  async priceList(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const list = await this.connections.withTenantClient(record, (c) =>
        listStorePriceList(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...list };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('students')
  async students(
    @Req() req: Request,
    @Query('q') q: string | undefined,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const students = await this.connections.withTenantClient(record, (c) =>
        searchStoreStudents(c, principal.accountId, q ?? ''),
      );
      return { tenantId: principal.tenantId, students };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('staff')
  async staff(
    @Req() req: Request,
    @Query('q') q: string | undefined,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const staff = await this.connections.withTenantClient(record, (c) =>
        searchStoreStaff(c, principal.accountId, q ?? ''),
      );
      return { tenantId: principal.tenantId, staff };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('departments')
  async departments(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const departments = await this.connections.withTenantClient(record, (c) =>
        listStoreDepartments(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, ...departments };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('counts')
  async counts(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const counts = await this.connections.withTenantClient(record, (c) =>
        listStockCounts(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, counts };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('counts')
  @HttpCode(201)
  async startCount(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const count = await this.connections.withTenantClient(record, (c) =>
        startStockCount(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, count };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('counts/:id')
  async oneCount(@Req() req: Request, @Param('id') id: string, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const count = await this.connections.withTenantClient(record, (c) =>
        getStockCount(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, count };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('counts/:id/lines')
  async countLines(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = StoreCountLinesPatchSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid count lines' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const count = await this.connections.withTenantClient(record, (c) =>
        patchStockCountLines(c, principal.accountId, id, parsed.data.lines),
      );
      return { tenantId: principal.tenantId, count };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('counts/:id/submit')
  @HttpCode(200)
  async submitCount(@Req() req: Request, @Param('id') id: string, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const count = await this.connections.withTenantClient(record, (c) =>
        submitStockCount(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, count };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('counts/:id/approve')
  @HttpCode(200)
  async approveCount(@Req() req: Request, @Param('id') id: string, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const count = await this.connections.withTenantClient(record, (c) =>
        approveStockCount(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, count };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('reports')
  async reports(
    @Req() req: Request,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const report = await this.connections.withTenantClient(record, (c) =>
        storeReports(c, principal.accountId, { ...(from ? { from } : {}), ...(to ? { to } : {}) }),
      );
      return { tenantId: principal.tenantId, ...report };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('export/stock')
  async exportStock(
    @Req() req: Request,
    @Res() res: Response,
    @Headers('x-forwarded-host') host?: string,
  ) {
    rejectRangeRequests(req);
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const file = await this.connections.withTenantClient(record, (c) =>
        exportStoreStock(c, principal.accountId),
      );
      applyPrivateDownloadHeaders(res, { contentType: file.contentType, filename: file.filename });
      res.status(200).send(file.body);
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('export/movements')
  async exportMoves(
    @Req() req: Request,
    @Res() res: Response,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Headers('x-forwarded-host') host?: string,
  ) {
    rejectRangeRequests(req);
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const file = await this.connections.withTenantClient(record, (c) =>
        exportStoreMovements(c, principal.accountId, { ...(from ? { from } : {}), ...(to ? { to } : {}) }),
      );
      applyPrivateDownloadHeaders(res, { contentType: file.contentType, filename: file.filename });
      res.status(200).send(file.body);
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('export/assets')
  async exportAssets(
    @Req() req: Request,
    @Res() res: Response,
    @Headers('x-forwarded-host') host?: string,
  ) {
    rejectRangeRequests(req);
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const file = await this.connections.withTenantClient(record, (c) =>
        exportStoreAssets(c, principal.accountId),
      );
      applyPrivateDownloadHeaders(res, { contentType: file.contentType, filename: file.filename });
      res.status(200).send(file.body);
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('assets')
  async assets(
    @Req() req: Request,
    @Query('q') q: string | undefined,
    @Query('categoryId') categoryId: string | undefined,
    @Query('status') status: string | undefined,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const assets = await this.connections.withTenantClient(record, (c) =>
        listStoreAssets(c, principal.accountId, {
          ...(q ? { q } : {}),
          ...(categoryId ? { categoryId } : {}),
          ...(status ? { status } : {}),
        }),
      );
      return { tenantId: principal.tenantId, assets };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('assets')
  @HttpCode(201)
  async addAsset(@Req() req: Request, @Body() body: unknown, @Headers('x-forwarded-host') host?: string) {
    const parsed = StoreAssetCreateSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid asset' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const asset = await this.connections.withTenantClient(record, (c) =>
        createStoreAsset(c, principal.accountId, {
          tagNumber: parsed.data.tagNumber,
          categoryId: parsed.data.categoryId,
          description: parsed.data.description,
          custodianType: parsed.data.custodianType,
          condition: parsed.data.condition,
          status: parsed.data.status,
          ...(parsed.data.location ? { location: parsed.data.location } : {}),
          ...(parsed.data.staffAccountId ? { staffAccountId: parsed.data.staffAccountId } : {}),
          ...(parsed.data.departmentLabel ? { departmentLabel: parsed.data.departmentLabel } : {}),
          ...(parsed.data.boughtOn ? { boughtOn: parsed.data.boughtOn } : {}),
          ...(parsed.data.costKobo != null ? { costKobo: parsed.data.costKobo } : {}),
          ...(parsed.data.serialNumber ? { serialNumber: parsed.data.serialNumber } : {}),
          ...(parsed.data.supplier ? { supplier: parsed.data.supplier } : {}),
        }),
      );
      return { tenantId: principal.tenantId, asset };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('assets/:assetId')
  async assetOne(
    @Req() req: Request,
    @Param('assetId') assetId: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        getStoreAsset(c, principal.accountId, assetId),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('assets/:assetId')
  async assetPatch(
    @Req() req: Request,
    @Param('assetId') assetId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = StoreAssetPatchSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid asset patch' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const asset = await this.connections.withTenantClient(record, (c) =>
        patchStoreAsset(c, principal.accountId, assetId, parsed.data),
      );
      return { tenantId: principal.tenantId, asset };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('assets/:assetId/allocate')
  @HttpCode(200)
  async assetAllocate(
    @Req() req: Request,
    @Param('assetId') assetId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = StoreAssetAllocateSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid allocation' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const asset = await this.connections.withTenantClient(record, (c) =>
        allocateStoreAsset(c, principal.accountId, assetId, parsed.data),
      );
      return { tenantId: principal.tenantId, asset };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('assets/:assetId/dispose')
  @HttpCode(200)
  async assetDispose(
    @Req() req: Request,
    @Param('assetId') assetId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = StoreAssetDisposeSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid disposal' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const result = await this.connections.withTenantClient(record, (c) =>
        disposeStoreAsset(c, principal.accountId, assetId, parsed.data),
      );
      return { tenantId: principal.tenantId, ...result };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('items')
  async items(
    @Req() req: Request,
    @Query('q') q: string | undefined,
    @Query('categoryId') categoryId: string | undefined,
    @Query('lowOnly') lowOnly: string | undefined,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const listed = await this.connections.withTenantClient(record, (c) =>
        listStoreItems(c, principal.accountId, {
          ...(q ? { q } : {}),
          ...(categoryId ? { categoryId } : {}),
          ...(lowOnly === '1' || lowOnly === 'true' ? { lowOnly: true } : {}),
        }),
      );
      return { tenantId: principal.tenantId, ...listed };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('items')
  @HttpCode(201)
  async addItem(@Req() req: Request, @Body() body: unknown, @Headers('x-forwarded-host') host?: string) {
    const parsed = StoreItemCreateSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid item' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const item = await this.connections.withTenantClient(record, (c) =>
        createStoreItem(c, principal.accountId, {
          name: parsed.data.name,
          categoryId: parsed.data.categoryId,
          ...(parsed.data.code ? { code: parsed.data.code } : {}),
          ...(parsed.data.unit ? { unit: parsed.data.unit } : {}),
          ...(parsed.data.reorderQty != null ? { reorderQty: parsed.data.reorderQty } : {}),
          ...(parsed.data.sellingPriceKobo !== undefined
            ? { sellingPriceKobo: parsed.data.sellingPriceKobo }
            : {}),
          ...(parsed.data.sizes ? { sizes: parsed.data.sizes } : {}),
          ...(parsed.data.notes ? { notes: parsed.data.notes } : {}),
        }),
      );
      return { tenantId: principal.tenantId, item };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('items/:id')
  async oneItem(@Req() req: Request, @Param('id') id: string, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const item = await this.connections.withTenantClient(record, (c) =>
        getStoreItem(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, item };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('items/:id')
  async patchItem(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = StoreItemPatchSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid item' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const item = await this.connections.withTenantClient(record, (c) =>
        patchStoreItem(c, principal.accountId, id, parsed.data),
      );
      return { tenantId: principal.tenantId, item };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('items/:id/stop')
  @HttpCode(200)
  async stop(@Req() req: Request, @Param('id') id: string, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const item = await this.connections.withTenantClient(record, (c) =>
        stopStoreItem(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, item };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('items/:id/sizes')
  @HttpCode(201)
  async addSize(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = StoreSizeCreateSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid size' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const item = await this.connections.withTenantClient(record, (c) =>
        addStoreSize(c, principal.accountId, id, parsed.data.sizeLabel),
      );
      return { tenantId: principal.tenantId, item };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch('sizes/:id')
  async sizePrice(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = StoreSizePatchSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid size' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const item = await this.connections.withTenantClient(record, (c) =>
        patchStoreSize(c, principal.accountId, id, parsed.data.sellingPriceKobo),
      );
      return { tenantId: principal.tenantId, item };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('items/:id/receive')
  @HttpCode(200)
  async receive(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = StoreReceiveSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid restock' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const item = await this.connections.withTenantClient(record, (c) =>
        receiveStoreStock(c, principal.accountId, id, {
          sizeId: parsed.data.sizeId,
          qty: parsed.data.qty,
          ...(parsed.data.unitCostKobo != null ? { unitCostKobo: parsed.data.unitCostKobo } : {}),
          ...(parsed.data.supplier ? { supplier: parsed.data.supplier } : {}),
          ...(parsed.data.deliveryNote ? { deliveryNote: parsed.data.deliveryNote } : {}),
        }),
      );
      return { tenantId: principal.tenantId, item };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('items/:id/issue')
  @HttpCode(200)
  async issue(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = StoreIssueSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid issue' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const item = await this.connections.withTenantClient(record, (c) =>
        issueStoreStock(c, principal.accountId, id, {
          sizeId: parsed.data.sizeId,
          qty: parsed.data.qty,
          issuedTo: parsed.data.issuedTo,
          ...(parsed.data.studentId ? { studentId: parsed.data.studentId } : {}),
          ...(parsed.data.staffAccountId ? { staffAccountId: parsed.data.staffAccountId } : {}),
          ...(parsed.data.classGroupId ? { classGroupId: parsed.data.classGroupId } : {}),
          ...(parsed.data.departmentLabel ? { departmentLabel: parsed.data.departmentLabel } : {}),
          ...(parsed.data.note ? { note: parsed.data.note } : {}),
        }),
      );
      return { tenantId: principal.tenantId, item };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('items/:id/sell')
  @HttpCode(200)
  async sell(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = StoreSellSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid sale' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const sold = await this.connections.withTenantClient(record, (c) =>
        sellStoreStock(c, principal.accountId, id, {
          sizeId: parsed.data.sizeId,
          qty: parsed.data.qty,
          studentId: parsed.data.studentId,
          ...(parsed.data.receiptNo ? { receiptNo: parsed.data.receiptNo } : {}),
        }),
      );
      return { tenantId: principal.tenantId, ...sold };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('items/:id/return')
  @HttpCode(200)
  async takeBack(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = StoreReturnSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid return' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const item = await this.connections.withTenantClient(record, (c) =>
        returnStoreStock(c, principal.accountId, id, {
          sizeId: parsed.data.sizeId,
          qty: parsed.data.qty,
          returnedBy: parsed.data.returnedBy,
          ...(parsed.data.studentId ? { studentId: parsed.data.studentId } : {}),
          ...(parsed.data.staffAccountId ? { staffAccountId: parsed.data.staffAccountId } : {}),
          ...(parsed.data.classGroupId ? { classGroupId: parsed.data.classGroupId } : {}),
          ...(parsed.data.departmentLabel ? { departmentLabel: parsed.data.departmentLabel } : {}),
          ...(parsed.data.note ? { note: parsed.data.note } : {}),
        }),
      );
      return { tenantId: principal.tenantId, item };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('items/:id/write-off')
  @HttpCode(200)
  async writeOff(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = StoreWriteOffSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid write-off' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const item = await this.connections.withTenantClient(record, (c) =>
        writeOffStoreStock(c, principal.accountId, id, parsed.data),
      );
      return { tenantId: principal.tenantId, item };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('locations')
  async locations(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const locations = await this.connections.withTenantClient(record, (c) =>
        listStoreLocations(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, locations };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('locations')
  @HttpCode(201)
  async addLocation(@Req() req: Request, @Body() body: unknown, @Headers('x-forwarded-host') host?: string) {
    const parsed = StoreLocationCreateSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid location' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const location = await this.connections.withTenantClient(record, (c) =>
        createStoreLocation(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, location };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('requisitions')
  async requisitions(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const requisitions = await this.connections.withTenantClient(record, (c) =>
        listStoreRequisitions(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, requisitions };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('requisitions')
  @HttpCode(201)
  async addRequisition(@Req() req: Request, @Body() body: unknown, @Headers('x-forwarded-host') host?: string) {
    const parsed = StoreRequisitionCreateSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid requisition' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const requisition = await this.connections.withTenantClient(record, (c) =>
        createStoreRequisition(c, principal.accountId, {
          requestedFor: parsed.data.requestedFor,
          lines: parsed.data.lines,
          ...(parsed.data.staffAccountId ? { staffAccountId: parsed.data.staffAccountId } : {}),
          ...(parsed.data.classGroupId ? { classGroupId: parsed.data.classGroupId } : {}),
          ...(parsed.data.departmentLabel ? { departmentLabel: parsed.data.departmentLabel } : {}),
          ...(parsed.data.locationId ? { locationId: parsed.data.locationId } : {}),
          ...(parsed.data.note ? { note: parsed.data.note } : {}),
        }),
      );
      return { tenantId: principal.tenantId, requisition };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('requisitions/:id/pack')
  async packRequisition(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const requisition = await this.connections.withTenantClient(record, (c) =>
        packStoreRequisition(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, requisition };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('requisitions/:id/deny')
  async denyRequisition(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const requisition = await this.connections.withTenantClient(record, (c) =>
        denyStoreRequisition(c, principal.accountId, id),
      );
      return { tenantId: principal.tenantId, requisition };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('packs')
  async packs(@Req() req: Request, @Headers('x-forwarded-host') host?: string) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const packs = await this.connections.withTenantClient(record, (c) =>
        listStorePacks(c, principal.accountId),
      );
      return { tenantId: principal.tenantId, packs };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('packs')
  @HttpCode(201)
  async addPack(@Req() req: Request, @Body() body: unknown, @Headers('x-forwarded-host') host?: string) {
    const parsed = StorePackCreateSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid pack' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const pack = await this.connections.withTenantClient(record, (c) =>
        createStorePack(c, principal.accountId, parsed.data),
      );
      return { tenantId: principal.tenantId, pack };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('packs/:id/issue')
  async issuePack(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = StorePackIssueSchema.safeParse(body);
    if (!parsed.success) throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid pack issue' });
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const packs = await this.connections.withTenantClient(record, (c) =>
        issueStorePack(c, principal.accountId, id, {
          studentId: parsed.data.studentId,
          ...(parsed.data.locationId ? { locationId: parsed.data.locationId } : {}),
        }),
      );
      return { tenantId: principal.tenantId, packs };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
