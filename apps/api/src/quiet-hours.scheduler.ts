import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Pool } from 'pg';
import { TenantConnectionManager } from '@myskolos/db';
import { createLogger } from '@myskolos/observability';
import { CONTROL_POOL, TENANT_CONNECTIONS } from './tenant.module.js';
import { sweepQuietHoursReleases } from './quiet-hours-sweep.js';

const log = createLogger('quiet-hours-scheduler');

@Injectable()
export class QuietHoursScheduler implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
  ) {}

  onModuleInit(): void {
    const configured = process.env.QUIET_HOURS_SWEEP_MS;
    const fallback = process.env.NODE_ENV === 'test' ? '0' : '60000';
    const sweepMs = Number(configured ?? fallback);
    if (!Number.isFinite(sweepMs) || sweepMs < 15_000) return;
    this.timer = setInterval(() => {
      void this.runSweep();
    }, sweepMs);
    this.timer.unref?.();
    log.info({ sweepMs }, 'quiet_hours_interval_armed');
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async runSweep(): Promise<void> {
    try {
      const result = await sweepQuietHoursReleases({
        controlPool: this.controlPool,
        connections: this.connections,
      });
      if (result.inAppReleased > 0 || result.emailsReleased > 0) {
        log.info(result, 'quiet_hours_interval_sweep');
      }
    } catch (err) {
      log.error({ err: String(err) }, 'quiet_hours_interval_failed');
    }
  }
}
