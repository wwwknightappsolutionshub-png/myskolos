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
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Pool } from 'pg';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  accountHasRole,
  addPlatformSupportTicketMessage,
  createPlatformSupportTicket,
  getPlatformSupportTicket,
  listPlatformSupportFaqs,
  listPlatformSupportKbArticles,
  listPlatformSupportTickets,
  type SupportTicketStatus,
} from '@myskolos/db';
import { CONTROL_POOL, TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';

/**
 * School-side support help desk (control-plane tickets; metadata + operator text only).
 */
@Controller('support')
export class SupportHelpController {
  constructor(
    @Inject(SCHOOL_SESSION) private readonly sessions: SchoolSessionService,
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
  ) {}

  private async requireSchoolAdmin(req: Request, forwardedHost?: string) {
    const principal = await this.sessions.requirePrincipal(req, forwardedHost);
    const record = await this.registry.resolveActiveByHost(principal.tenantHost);
    if (record.id !== principal.tenantId) {
      throw new ForbiddenException({ code: 'TENANT_MISMATCH' });
    }
    const admin = await this.connections.withTenantClient(record, (c) =>
      accountHasRole(c, principal.accountId, 'school_admin'),
    );
    if (!admin) throw new ForbiddenException({ code: 'ROLE_REQUIRED', message: 'school_admin required' });
    return { principal, record };
  }

  private mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      if (err.code === 'TICKET_NOT_FOUND') {
        throw new NotFoundException({ code: err.code, message: err.message });
      }
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }

  @Get('tickets')
  async listTickets(
    @Req() req: Request,
    @Query('status') status?: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal } = await this.requireSchoolAdmin(req, forwardedHost);
    const allowed: SupportTicketStatus[] = [
      'open',
      'in_progress',
      'waiting_school',
      'resolved',
      'closed',
    ];
    const st = allowed.find((s) => s === status);
    try {
      return {
        tickets: await listPlatformSupportTickets(this.controlPool, {
          tenantId: principal.tenantId,
          status: st,
        }),
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('tickets')
  @HttpCode(201)
  async createTicket(
    @Req() req: Request,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal } = await this.requireSchoolAdmin(req, forwardedHost);
    try {
      const ticket = await createPlatformSupportTicket(this.controlPool, {
        actorId: principal.accountId,
        actorKind: 'school',
        tenantId: principal.tenantId,
        subject: String(body.subject ?? ''),
        body: String(body.body ?? ''),
        priority:
          body.priority === 'low' ||
          body.priority === 'high' ||
          body.priority === 'urgent' ||
          body.priority === 'normal'
            ? body.priority
            : 'normal',
        category: String(body.category ?? 'general'),
      });
      return { ticket };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('tickets/:id')
  async getTicket(
    @Req() req: Request,
    @Param('id') id: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal } = await this.requireSchoolAdmin(req, forwardedHost);
    try {
      return {
        ticket: await getPlatformSupportTicket(this.controlPool, {
          ticketId: id,
          tenantId: principal.tenantId,
          includeMessages: true,
        }),
      };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post('tickets/:id/messages')
  @HttpCode(201)
  async postMessage(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal } = await this.requireSchoolAdmin(req, forwardedHost);
    try {
      const message = await addPlatformSupportTicketMessage(this.controlPool, {
        actorId: principal.accountId,
        actorKind: 'school',
        ticketId: id,
        body: String(body.body ?? ''),
        tenantScopeId: principal.tenantId,
      });
      return { message };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get('kb')
  async listKb(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    await this.requireSchoolAdmin(req, forwardedHost);
    return {
      articles: await listPlatformSupportKbArticles(this.controlPool, {
        audience: 'school_admin',
        publishedOnly: true,
      }),
    };
  }

  @Get('faqs')
  async listFaqs(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    await this.requireSchoolAdmin(req, forwardedHost);
    return {
      faqs: await listPlatformSupportFaqs(this.controlPool, {
        audience: 'school_admin',
        publishedOnly: true,
      }),
    };
  }
}