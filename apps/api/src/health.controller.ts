import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import type { AppEnv } from '@myskolos/contracts';
import type { Pool } from 'pg';
import { TenantConnectionManager } from '@myskolos/db';
import { CONTROL_POOL, ENV, TENANT_CONNECTIONS } from './tenant.module.js';
import { collectReadiness } from './readiness-collect.js';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
    @Inject(ENV) private readonly env: AppEnv,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
  ) {}

  /** Process is up. This does not check databases or other dependencies. */
  @Get('live')
  live() {
    return { status: 'ok', scope: 'process' };
  }

  /**
   * Readiness probes local dependencies. It does not read school records.
   * Optional services can be down without making the process not ready.
   * This is not a production-host or Contabo check.
   */
  @Get('ready')
  async ready() {
    const report = await collectReadiness(this.env, this.controlPool, this.connections);
    if (report.status !== 'ready') {
      throw new ServiceUnavailableException(report);
    }
    return report;
  }
}
