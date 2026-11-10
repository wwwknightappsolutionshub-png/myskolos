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
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  CalendarEventCreateSchema,
  CalendarEventPatchSchema,
  CalendarHolidayHideSchema,
  CalendarHolidayShowSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  createCalendarEvent,
  getSchoolCalendar,
  hidePublicHoliday,
  showPublicHoliday,
  patchCalendarEvent,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';
import { RequireSchoolSessionGuard } from './school-auth.guard.js';

@Controller('calendar')
@UseGuards(RequireSchoolSessionGuard)
export class CalendarController {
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
    throw new ForbiddenException({ code: 'CALENDAR_UNAVAILABLE', message: 'Unable to load calendar' });
  }

  @Get()
  async list(
    @Req() req: Request,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const pack = await this.connections.withTenantClient(record, (c) =>
        getSchoolCalendar(c, principal.accountId, from, to),
      );
      return { tenantId: principal.tenantId, ...pack };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post()
  @HttpCode(201)
  async create(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = CalendarEventCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid calendar event' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const event = await this.connections.withTenantClient(record, (c) =>
        createCalendarEvent(c, principal.accountId, {
          title: parsed.data.title,
          eventDate: parsed.data.eventDate,
          ...(parsed.data.body !== undefined ? { body: parsed.data.body } : {}),
          ...(parsed.data.endsOn !== undefined ? { endsOn: parsed.data.endsOn } : {}),
          ...(parsed.data.category !== undefined ? { category: parsed.data.category } : {}),
          ...(parsed.data.showOnWebsite !== undefined ? { showOnWebsite: parsed.data.showOnWebsite } : {}),
          ...(parsed.data.askReply !== undefined ? { askReply: parsed.data.askReply } : {}),
        }),
      );
      return { tenantId: principal.tenantId, event };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('holidays/show')
  @HttpCode(200)
  async showHoliday(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = CalendarHolidayShowSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid holiday' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const pack = await this.connections.withTenantClient(record, (c) =>
        showPublicHoliday(c, principal.accountId, parsed.data.holidayCode),
      );
      return { tenantId: principal.tenantId, ...pack };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('holidays/hide')
  @HttpCode(200)
  async hideHoliday(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = CalendarHolidayHideSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid holiday' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const pack = await this.connections.withTenantClient(record, (c) =>
        hidePublicHoliday(c, principal.accountId, parsed.data.holidayCode),
      );
      return { tenantId: principal.tenantId, ...pack };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch(':id')
  async patch(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') host?: string,
  ) {
    const parsed = CalendarEventPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid calendar patch' });
    }
    const { principal, record } = await this.tenantFor(req, host);
    try {
      const event = await this.connections.withTenantClient(record, (c) =>
        patchCalendarEvent(c, principal.accountId, id, parsed.data),
      );
      return { tenantId: principal.tenantId, event };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
