import { platformApiBase } from '@/lib/platform-session';
import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import {
  formatReadinessCheck,
  parseReadinessJson,
  type ReadinessBody,
} from '@/lib/readiness-display';
import { PlatformModuleShell } from '../cc-components';

export const dynamic = 'force-dynamic';

/**
 * Honest control-plane health view — does not claim full-stack readiness.
 */
export default async function PlatformHealthPage() {
  const group = getPlatformMenuGroup('operations')!;
  const base = platformApiBase();
  let body: ReadinessBody | null = null;
  let httpStatus = 0;
  let loadError = false;

  try {
    const res = await fetch(`${base}/api/v1/health/ready`, { cache: 'no-store' });
    httpStatus = res.status;
    body = parseReadinessJson(await res.json().catch(() => null));
    if (!res.ok && !body) loadError = true;
  } catch {
    loadError = true;
  }

  const ready = body?.status === 'ready' && httpStatus === 200;

  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="Control-plane health"
      purpose="Live probe of the platform control database only. This is not full-stack operational readiness."
      actions={[
        { href: '/platform/operations', label: 'Operations' },
        { href: '/platform', label: 'Overview', primary: true },
      ]}
      stats={[
        {
          label: 'Probe',
          value: loadError ? 'Error' : ready ? 'Ready' : 'Not ready',
          note: `HTTP ${httpStatus || '—'}`,
          textValue: true,
        },
        {
          label: 'Scope',
          value: body?.scope || 'control_plane_only',
          note: 'Not tenant DBs / workers',
          textValue: true,
        },
        {
          label: 'Control DB',
          value: formatReadinessCheck(body?.checks?.controlDatabase),
          note: loadError ? 'Unavailable' : 'Ready check',
          textValue: true,
        },
      ]}
    >
      <section className="ms-desk-panel">
        <header className="ms-desk-panel-head">
          <div>
            <h2>Probe detail</h2>
            <p>Honest residual risk stays visible</p>
          </div>
        </header>
        {loadError ? (
          <p className="ms-ov-quiet">Unable to reach the ready endpoint.</p>
        ) : (
          <dl className="ms-desk-profile-grid">
            <div className="ms-desk-metric">
              <dt>Status</dt>
              <dd>{body?.status ?? '—'}</dd>
            </div>
            <div className="ms-desk-metric">
              <dt>Scope</dt>
              <dd>{body?.scope ?? '—'}</dd>
            </div>
            <div className="ms-desk-metric">
              <dt>Residual risk</dt>
              <dd>{body?.residualRisk ?? '—'}</dd>
            </div>
            <div className="ms-desk-metric">
              <dt>Control database</dt>
              <dd>{formatReadinessCheck(body?.checks?.controlDatabase)}</dd>
            </div>
          </dl>
        )}
      </section>
    </PlatformModuleShell>
  );
}
