import Link from 'next/link';
import { platformApiBase } from '@/lib/platform-session';
import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import {
  formatReadinessCheck,
  parseReadinessJson,
  type ReadinessBody,
} from '@/lib/readiness-display';
import { PlatformModuleShell } from '../cc-components';
import { PlatformDeskCallout, PlatformSection } from '../platform-desk';
import { PlatformMetricCard, PlatformMetricGrid } from '../platform-layout';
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
      showRelated={false}
      showCatalogCoverage={false}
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
      <div className="ms-plat-panel-stack ms-operations-page">
        <PlatformDeskCallout className="ms-plat-callout--scope">
          Worker receipts, maintenance windows, and incidents are stored on the control plane. They
          describe platform health and operator comms — not classroom or finance workflows.
        </PlatformDeskCallout>

        <PlatformSection
          className="ms-plat-section--after-callout"
          title="API & control-plane health"
          description="Latest ready probe — open the health desk for sampled tenant checks and incidents."
          actions={
            <Link className="ms-plat-section-cta" href="/platform/health">
              Open probe detail
            </Link>
          }
        >
          {unreachable ? (
            <p className="ms-empty ms-flags-empty">Health endpoint unreachable.</p>
          ) : (
            <PlatformMetricGrid>
              <PlatformMetricCard
                label="Status"
                value={body?.status ?? `HTTP ${httpStatus}`}
                note={ready ? 'Ready' : 'Review checks'}
                textValue
              />
              <PlatformMetricCard
                label="Residual risk"
                value={body?.residualRisk ?? '—'}
                note="Documented on probe"
                textValue
              />
              <PlatformMetricCard
                label="Control database"
                value={formatReadinessCheck(body?.checks?.controlDatabase)}
                note={`HTTP ${httpStatus}`}
                textValue
              />
            </PlatformMetricGrid>
          )}
        </PlatformSection>

        <LiveCrudListPanel
          sectionClassName="ms-plat-section--nested"
          title="Worker job receipts"
          hint="Recent background job outcomes — useful when diagnosing queue or worker issues."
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
          sectionClassName="ms-plat-section--nested"
          title="Incident register"
          hint="Open and track platform incidents — severity, owner, and status for operators."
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
          createDisclosureSummary="Log incident"
          createLead="Creates a control-plane incident record for operators — not an automatic alert."
          createSubmitLabel="Save incident"
          createFields={[
            { name: 'title', label: 'Title' },
            { name: 'severity', label: 'Severity', placeholder: 'medium' },
            { name: 'summary', label: 'Summary' },
            { name: 'ownerLabel', label: 'Owner label' },
          ]}
        />
      </div>
    </PlatformModuleShell>
  );
}