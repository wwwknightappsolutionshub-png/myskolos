/** Engineering defaults for scanner resource bounds (OD-25 remains OPEN). */

export function resolveScanMaxBytes(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.FILE_SCAN_MAX_BYTES;
  if (!raw) return 5 * 1024 * 1024;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 5 * 1024 * 1024;
}

export function resolveScanTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.FILE_SCAN_TIMEOUT_MS;
  if (!raw) return 30_000;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 30_000;
}

export function resolveScanConcurrency(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.FILE_SCAN_CONCURRENCY;
  if (!raw) return 2;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.min(8, Math.floor(n)) : 2;
}

/** Max age of ClamAV signature DB before clean verdicts are refused. Default 7 days. */
export function resolveSignatureMaxAgeHours(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.CLAMAV_SIGNATURE_MAX_AGE_HOURS;
  if (!raw) return 24 * 7;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 24 * 7;
}

export class ScanConcurrencyGate {
  private active = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(private readonly max: number) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
    this.active += 1;
    try {
      return await fn();
    } finally {
      this.active -= 1;
      const next = this.waiters.shift();
      if (next) next();
    }
  }
}
