/**
 * Local readiness decision. Liveness is a separate endpoint.
 * Optional checks are reported and do not, by themselves, make the process not ready.
 * No connection strings, school records, or secret values belong in the result.
 */
export type ProbeState = 'ok' | 'fail' | 'unavailable' | 'timeout' | 'disabled';

export type ReadinessCheck = {
  state: ProbeState;
  required: boolean;
  detail: string;
};

export type ReadinessReport = {
  status: 'ready' | 'not_ready';
  scope: 'local_dependency_probes';
  liveness: 'separate';
  checks: Record<string, ReadinessCheck>;
  residualRisk: string;
};

const RESIDUAL =
  'Public DNS, TLS certificates, a production host, and Contabo off-host backup are not checked. A passing local probe is not production readiness.';

export function decideReadiness(checks: Record<string, ReadinessCheck>): ReadinessReport {
  const blocked = Object.values(checks).some(
    (check) => check.required && check.state !== 'ok',
  );
  return {
    status: blocked ? 'not_ready' : 'ready',
    scope: 'local_dependency_probes',
    liveness: 'separate',
    checks,
    residualRisk: RESIDUAL,
  };
}

export async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function probeFromError(err: unknown, required: boolean): ReadinessCheck {
  const message = err instanceof Error ? err.message : '';
  if (message === 'timeout') {
    return { state: 'timeout', required, detail: 'Probe timed out' };
  }
  return { state: 'unavailable', required, detail: 'Probe could not complete' };
}
