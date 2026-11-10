import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Pool } from 'pg';
import { TenantConnectionManager } from '@myskolos/db';
import { createLogger } from '@myskolos/observability';
import { CONTROL_POOL, TENANT_CONNECTIONS } from './tenant.module.js';
import { sweepAllActiveOnboardingReminders } from './onboarding-reminder-sweep.js';
import { sweepTransportReminders } from './transport-reminder-sweep.js';

const log = createLogger('onboarding-reminder-scheduler');

/**
 * Optional Target A interval sweep. Enable with ONBOARDING_REMINDER_SWEEP_MS >= 60000.
 * Manual trigger: POST /api/v1/platform/operations/onboarding-reminders/sweep
 */
@Injectable()
export class OnboardingReminderScheduler implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    @Inject(CONTROL_POOL) private readonly controlPool: Pool,
    @Inject(TENANT_CONNECTIONS) private readonly connections: TenantConnectionManager,
  ) {}

  onModuleInit(): void {
    const sweepMs = Number(process.env.ONBOARDING_REMINDER_SWEEP_MS ?? '0');
    if (!Number.isFinite(sweepMs) || sweepMs < 60_000) {
      return;
    }
    this.timer = setInterval(() => {
      void this.runSweep();
    }, sweepMs);
    this.timer.unref?.();
    log.info({ sweepMs }, 'onboarding_reminder_interval_armed');
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async runSweep(): Promise<void> {
    try {
      const result = await sweepAllActiveOnboardingReminders({
        controlPool: this.controlPool,
        connections: this.connections,
      });
      await sweepTransportReminders({
        controlPool: this.controlPool,
        connections: this.connections,
      });
      log.info({ tenantsSwept: result.tenantsSwept }, 'onboarding_reminder_interval_sweep');
    } catch (err) {
      log.error({ err: String(err) }, 'onboarding_reminder_interval_failed');
    }
  }
}
