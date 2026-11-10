import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  AssignmentPatchSchema,
  FormTeacherCreateSchema,
  TeachingCreateSchema,
} from '@myskolos/contracts';
import {
  TenantAccessError,
  TenantConnectionManager,
  TenantRegistry,
  accountHasRole,
  createFormTeacherAssignment,
  createTeachingAssignment,
  getFormTeacherAssignment,
  getTeachingAssignment,
  listFormTeacherAssignments,
  listTeachingAssignments,
  updateFormTeacherAssignment,
  updateTeachingAssignment,
} from '@myskolos/db';
import { TENANT_CONNECTIONS, TENANT_REGISTRY } from './tenant.module.js';
import { SCHOOL_SESSION, SchoolSessionService } from './session.service.js';

abstract class AssignmentBaseController {
  constructor(
    protected readonly sessions: SchoolSessionService,
    protected readonly registry: TenantRegistry,
    protected readonly connections: TenantConnectionManager,
  ) {}

  protected async tenantFor(req: Request, forwardedHost?: string) {
    const principal = await this.sessions.requirePrincipal(req, forwardedHost);
    const record = await this.registry.resolveActiveByHost(principal.tenantHost);
    if (record.id !== principal.tenantId) {
      throw new ForbiddenException({ code: 'TENANT_MISMATCH' });
    }
    return { principal, record };
  }

  protected async requireAdmin(client: Parameters<typeof accountHasRole>[0], accountId: string) {
    const ok = await accountHasRole(client, accountId, 'school_admin');
    if (!ok) throw new TenantAccessError('ROLE_REQUIRED', 'school_admin required');
  }

  protected mapErr(err: unknown): never {
    if (err instanceof TenantAccessError) {
      throw new ForbiddenException({ code: err.code, message: err.message });
    }
    throw err;
  }
}

@Controller('form-teacher-assignments')
export class FormTeacherAssignmentsController extends AssignmentBaseController {
  constructor(
    @Inject(SCHOOL_SESSION) sessions: SchoolSessionService,
    @Inject(TENANT_REGISTRY) registry: TenantRegistry,
    @Inject(TENANT_CONNECTIONS) connections: TenantConnectionManager,
  ) {
    super(sessions, registry, connections);
  }

  @Get()
  async list(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const assignments = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return listFormTeacherAssignments(c);
      });
      return { tenantId: principal.tenantId, assignments };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':assignmentId')
  async getOne(
    @Req() req: Request,
    @Param('assignmentId') assignmentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const assignment = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        const found = await getFormTeacherAssignment(c, assignmentId);
        if (!found) throw new TenantAccessError('ASSIGNMENT_NOT_FOUND', 'assignment not found');
        return found;
      });
      return { tenantId: principal.tenantId, assignment };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post()
  async create(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = FormTeacherCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid assignment' });
    }
    try {
      const assignment = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return createFormTeacherAssignment(c, principal.accountId, parsed.data);
      });
      return { tenantId: principal.tenantId, assignment };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch(':assignmentId')
  async patch(
    @Req() req: Request,
    @Param('assignmentId') assignmentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = AssignmentPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({
        code: 'VALIDATION_ERROR',
        message: 'Invalid assignment patch',
      });
    }
    try {
      const assignment = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return updateFormTeacherAssignment(c, principal.accountId, assignmentId, parsed.data);
      });
      return { tenantId: principal.tenantId, assignment };
    } catch (err) {
      this.mapErr(err);
    }
  }
}

@Controller('teaching-assignments')
export class TeachingAssignmentsController extends AssignmentBaseController {
  constructor(
    @Inject(SCHOOL_SESSION) sessions: SchoolSessionService,
    @Inject(TENANT_REGISTRY) registry: TenantRegistry,
    @Inject(TENANT_CONNECTIONS) connections: TenantConnectionManager,
  ) {
    super(sessions, registry, connections);
  }

  @Get()
  async list(@Req() req: Request, @Headers('x-forwarded-host') forwardedHost?: string) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const assignments = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return listTeachingAssignments(c);
      });
      return { tenantId: principal.tenantId, assignments };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Get(':assignmentId')
  async getOne(
    @Req() req: Request,
    @Param('assignmentId') assignmentId: string,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    try {
      const assignment = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        const found = await getTeachingAssignment(c, assignmentId);
        if (!found) throw new TenantAccessError('ASSIGNMENT_NOT_FOUND', 'assignment not found');
        return found;
      });
      return { tenantId: principal.tenantId, assignment };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Post()
  async create(
    @Req() req: Request,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = TeachingCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({ code: 'VALIDATION_ERROR', message: 'Invalid assignment' });
    }
    try {
      const assignment = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return createTeachingAssignment(c, principal.accountId, parsed.data);
      });
      return { tenantId: principal.tenantId, assignment };
    } catch (err) {
      this.mapErr(err);
    }
  }

  @Patch(':assignmentId')
  async patch(
    @Req() req: Request,
    @Param('assignmentId') assignmentId: string,
    @Body() body: unknown,
    @Headers('x-forwarded-host') forwardedHost?: string,
  ) {
    const { principal, record } = await this.tenantFor(req, forwardedHost);
    const parsed = AssignmentPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new ForbiddenException({
        code: 'VALIDATION_ERROR',
        message: 'Invalid assignment patch',
      });
    }
    try {
      const assignment = await this.connections.withTenantClient(record, async (c) => {
        await this.requireAdmin(c, principal.accountId);
        return updateTeachingAssignment(c, principal.accountId, assignmentId, parsed.data);
      });
      return { tenantId: principal.tenantId, assignment };
    } catch (err) {
      this.mapErr(err);
    }
  }
}
