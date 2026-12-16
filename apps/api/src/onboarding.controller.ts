import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  Inject,
  Post,
  Get,
  Param,
  BadRequestException,
  Req,
} from '@nestjs/common';
import type { AppEnv } from '@myskolos/contracts';
import { ProvisionSchoolRequestSchema } from '@myskolos/contracts';
import type { Pool } from 'pg';
import type { Request } from 'express';
import { TenantProvisioner, TenantRegistry, ProvisioningError } from '@myskolos/db';
import { CONTROL_POOL, ENV, TENANT_PROVISIONER, TENANT_REGISTRY } from './tenant.module.js';
import { assertProvisioningAuthorized } from './provisioning-auth.js';

/**
 * School onboarding / provisioning API.
 * A school is activated only after successful DB/role/migration/health steps.
 */
@Controller('onboarding')
export class OnboardingController {
  constructor(
    @Inject(ENV) private readonly env: AppEnv,
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
    @Inject(TENANT_PROVISIONER) private readonly provisioner: TenantProvisioner,
    @Inject(TENANT_REGISTRY) private readonly registry: TenantRegistry,
  ) {}

  @Post('schools')
  @HttpCode(201)
  async createSchool(@Req() req: Request, @Body() body: unknown) {
    await assertProvisioningAuthorized(req, this.env, this.controlPool);
    const parsed = ProvisionSchoolRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'INVALID_INPUT' });
    }
    const { displayName, slug, primaryHost } = parsed.data;
    try {
      const tenant = await this.provisioner.provision({
        displayName,
        ...(slug ? { slug } : {}),
        primaryHost: primaryHost.trim().toLowerCase(),
      });
      if (tenant.lifecycleState !== 'ACTIVE') {
        throw new ForbiddenException({ code: 'NOT_ACTIVE', state: tenant.lifecycleState });
      }
      return {
        tenantId: tenant.id,
        slug: tenant.slug,
        primaryHost: tenant.primaryHost,
        lifecycleState: tenant.lifecycleState,
        schemaVersion: tenant.schemaVersion,
      };
    } catch (err) {
      if (err instanceof ProvisioningError) {
        throw new BadRequestException({ code: err.code, message: err.message });
      }
      throw err;
    }
  }

  @Get('schools/:tenantId')
  async getSchool(@Req() req: Request, @Param('tenantId') tenantId: string) {
    await assertProvisioningAuthorized(req, this.env, this.controlPool);
    const tenant = await this.registry.getById(tenantId);
    if (!tenant) throw new ForbiddenException({ code: 'TENANT_UNKNOWN' });
    return {
      tenantId: tenant.id,
      slug: tenant.slug,
      primaryHost: tenant.primaryHost,
      lifecycleState: tenant.lifecycleState,
      schemaVersion: tenant.schemaVersion,
      // Never return secret_ref or connection material
    };
  }

  @Post('schools/:tenantId/suspend')
  @HttpCode(200)
  async suspend(@Req() req: Request, @Param('tenantId') tenantId: string) {
    await assertProvisioningAuthorized(req, this.env, this.controlPool);
    await this.provisioner.suspend(tenantId);
    const tenant = await this.registry.getById(tenantId);
    return { tenantId, lifecycleState: tenant?.lifecycleState ?? 'UNKNOWN' };
  }
}