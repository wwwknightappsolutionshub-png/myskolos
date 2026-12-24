import { platformApiBase } from '@/lib/platform-session';
import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import {
  formatReadinessCheck,
  parseReadinessJson,
  type ReadinessBody,
} from '@/lib/readiness-display';
import { PlatformModuleShell } from '../cc-components';
import { LiveCrudListPanel } from '../cc-live-panels';
import { MaintenanceWindowsPanel } from './maintenance-windows-panel';

export const dynamic = 'force-dynamic';

export default async function PlatformOperationsPage() {
  const group = getPlatformMenuGroup('operations')!;
  let body: ReadinessBody | null = null;
  let httpStatus = 0;
  let unreachable = false;
  try {
    const res = await fetch(`${platformApiBase()}/api/v1/health/ready`, { cache: 'no-store' });
    httpStatus = res.status;
    body = parseReadinessJson(await res.json().catch(() => null));
  } catch {
    unreachable = true;
  }
  const ready = body?.status === 'ready' && httpStatus === 200;

  return (
    <PlatformModuleShell
      group={group}
      kicker="Platform services"
      title="Operations"
      purpose="Control-plane run state and incidents — not school academic operations."
      actions={[
        { href: '/platform/operations/health', label: 'Ops health desk' },
        { href: '/platform/health', label: 'Control-plane probe' },
        { href: '/platform/security-audit', label: 'Security audit', primary: true },
      ]}
      stats={[
        {
          label: 'Probe',
          value: unreachable ? 'Error' : ready ? 'Ready' : 'Not ready',
          note: `HTTP ${httpStatus || '—'}`,
          textValue: true,
        },
        {
          label: 'Scope',
          value: body?.scope || 'control_plane_only',
          note: 'Not tenant DBs',
          textValue: true,
        },
        {
          label: 'Control DB',
          value: formatReadinessCheck(body?.checks?.controlDatabase),
          note: unreachable ? 'Unavailable' : 'Ready check',
          textValue: true,
        },
      ]}
    >
      <section className="ms-desk-panel">
        <header className="ms-desk-panel-head">
          <div>
            <h2>API &amp; control-plane health</h2>
            <p>Live probe · residual risk stays visible</p>
          </div>
          <a className="ms-cc-page-btn" href="/platform/health">
            Open detail
          </a>
        </header>
        {unreachable ? (
          <p className="ms-empty">Health endpoint unreachable.</p>
        ) : (
          <dl className="ms-desk-profile-grid">
            <div className="ms-desk-metric">
              <dt>Status</dt>
              <dd>
                <span
                  className={
                    ready ? 'ms-sg-status ms-sg-status-ok' : 'ms-sg-status ms-sg-status-pending'
                  }
                >
                  {body?.status ?? `HTTP ${httpStatus}`}
                </span>
              </dd>
            </div>
            <div className="ms-desk-metric">
              <dt>Residual risk</dt>
              <dd>{body?.residualRisk ?? '—'}</dd>
            </div>
          </dl>
        )}
      </section>

      <LiveCrudListPanel
        title="Worker job receipts"
        hint="Existing worker_job_receipts table"
        loadPath="/workers/receipts"
        listKey="receipts"
        columns={[
          { key: 'jobId', label: 'Job' },
          { key: 'jobType', label: 'Type' },
          { key: 'outcome', label: 'Outcome' },
          { key: 'tenantId', label: 'Tenant' },
          { key: 'createdAt', label: 'Created' },
        ]}
      />
      <MaintenanceWindowsPanel />
      <LiveCrudListPanel
        title="Incident register"
        hint="Persisted platform_incidents"
        loadPath="/incidents"
        listKey="incidents"
        columns={[
          { key: 'title', label: 'Title' },
          { key: 'severity', label: 'Severity' },
          { key: 'status', label: 'Status' },
          { key: 'ownerLabel', label: 'Owner' },
          { key: 'openedAt', label: 'Opened' },
        ]}
        createPath="/incidents"
        createExpectedStatus={201}
        createFields={[
          { name: 'title', label: 'Title' },
          { name: 'severity', label: 'Severity', placeholder: 'medium' },
          { name: 'summary', label: 'Summary' },
          { name: 'ownerLabel', label: 'Owner label' },
        ]}
      />
    </PlatformModuleShell>
  );
}
