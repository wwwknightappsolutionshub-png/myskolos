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
} from '@nestjs/common';
import type { AppEnv } from '@myskolos/contracts';
import type { Pool } from 'pg';
import { TenantProvisioner, TenantRegistry, ProvisioningError } from '@myskolos/db';
import { CONTROL_POOL, ENV, TENANT_PROVISIONER, TENANT_REGISTRY } from './tenant.module.js';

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
  async createSchool(
    @Body()
    body: {
      displayName?: string;
      slug?: string;
      primaryHost?: string;
    },
  ) {
    if (this.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_PROVISIONING !== '1') {
      throw new ForbiddenException({
        code: 'PROVISIONING_DISABLED',
        message: 'Production provisioning requires explicit operational enablement',
      });
    }
    const displayName = String(body.displayName ?? '').trim();
    const primaryHost = String(body.primaryHost ?? '')
      .trim()
      .toLowerCase();
    if (!displayName || !primaryHost) {
      throw new BadRequestException({ code: 'INVALID_INPUT' });
    }
    try {
      const tenant = await this.provisioner.provision({
        displayName,
        ...(body.slug ? { slug: String(body.slug) } : {}),
        primaryHost,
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
  async getSchool(@Param('tenantId') tenantId: string) {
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
  async suspend(@Param('tenantId') tenantId: string) {
    if (this.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_PROVISIONING !== '1') {
      throw new ForbiddenException({ code: 'PROVISIONING_DISABLED' });
    }
    await this.provisioner.suspend(tenantId);
    const tenant = await this.registry.getById(tenantId);
    return { tenantId, lifecycleState: tenant?.lifecycleState ?? 'UNKNOWN' };
  }
}
