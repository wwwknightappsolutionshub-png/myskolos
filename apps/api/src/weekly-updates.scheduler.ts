import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Pool } from 'pg';
import { TenantConnectionManager } from '@myskolos/db';
import { createLogger } from '@myskolos/observability';
import { CONTROL_POOL, TENANT_CONNECTIONS } from './tenant.module.js';
import { sweepWeeklyParentUpdates } from './weekly-updates-sweep.js';

const log = createLogger('weekly-updates-scheduler');

@Injectable()
export class WeeklyUpdatesScheduler implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
  ) {}

  onModuleInit(): void {
    const configured = process.env.WEEKLY_UPDATES_SWEEP_MS;
    const fallback = process.env.NODE_ENV === 'test' ? '0' : '3600000';
    const sweepMs = Number(configured ?? fallback);
    if (!Number.isFinite(sweepMs) || sweepMs < 60_000) return;
    this.timer = setInterval(() => {
      void this.runSweep();
    }, sweepMs);
    this.timer.unref?.();
    log.info({ sweepMs }, 'weekly_updates_interval_armed');
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async runSweep(): Promise<void> {
    try {
      const result = await sweepWeeklyParentUpdates({
        controlPool: this.controlPool,
        connections: this.connections,
      });
      if (result.tenantsSwept > 0) {
        log.info(result, 'weekly_updates_interval_sweep');
      }
    } catch (err) {
      log.error({ err: String(err) }, 'weekly_updates_interval_failed');
    }
  }
}
