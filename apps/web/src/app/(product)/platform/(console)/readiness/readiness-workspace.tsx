import Link from 'next/link';
import type { PlatformMenuGroup } from '@/lib/platform-control-centre';
import { ConnectionBadge } from '../cc-components';
import { HostingReadinessPanel } from '../hosting-readiness-panel';
import { PlatformDeskCallout, PlatformSection, PlatformTableRegion } from '../platform-desk';
import { PlatformMetricCard, PlatformMetricGrid } from '../platform-layout';

/**
 * Operational readiness summary — docs/47 classes A–F; not a competing tracker.
 * Update handbook evidence when rows change.
 */
export const READINESS_ROWS = [
  {
    id: 'a-staging',
    classId: 'A',
    title: 'Restricted staging security profile',
    severity: 'High',
    role: 'Owner + platform ops',
    environment: 'Staging',
    status: 'PARTIAL',
    dependency: 'Owner ack + live host / TLS evidence',
    milestone: 'docs/47 section 6 #1',
    evidence: 'docs/47; infra/deploy/restricted-staging-security-profile.md',
  },
  {
    id: 'c-nav',
    classId: 'C',
    title: 'Platform Control Centre full menu surfaces',
    severity: 'Medium',
    role: 'Platform engineering',
    environment: 'Local Target A',
    status: 'IN PROGRESS — verify this release',
    dependency: 'Honest connection labels; backend integrations remain finite follow-ups',
    milestone: 'This UI milestone',
    evidence: 'apps/web platform/(console); docs/47 section 8',
  },
  {
    id: 'c-email-proof',
    classId: 'C',
    title: 'Email provider mode / SMTP dashboard vendor proof',
    severity: 'Medium',
    role: 'Platform ops',
    environment: 'Local / staging lab',
    status: 'PASS (lab Wave 6)',
    dependency: 'Lab outbox is not a live mailbox',
    milestone: 'docs/47 class C',
    evidence: '/platform/email Outbox; wave6-email e2e',
  },
  {
    id: 'd-contabo',
    classId: 'D',
    title: 'Contabo storage SKU / restore drills',
    severity: 'High (production only)',
    role: 'Owner',
    environment: 'Production / DR',
    status: 'DEFERRED',
    dependency: 'Owner supplies SKU/region/keys; drills before RPO/RTO claims',
    milestone: 'Phase 3 / class D',
    evidence: 'docs/12, docs/32, docs/33',
  },
  {
    id: 'd-target-b',
    classId: 'D',
    title: 'Target B go + public privacy',
    severity: 'High (live data)',
    role: 'Owner',
    environment: 'Live pilot',
    status: 'BLOCKED on owner go',
    dependency: 'OD-12 close + explicit Target B decision',
    milestone: 'docs/43',
    evidence: 'docs/47 class D/F',
  },
  {
    id: 'e-p1',
    classId: 'E',
    title: 'P1 modules (payments, AI, Result PIN, and related)',
    severity: 'Low for Target A',
    role: 'Product',
    environment: 'Later phase',
    status: 'DEFERRED-APPROVED',
    dependency: 'ADR-015 later-phase gate',
    milestone: 'P1',
    evidence: 'ADR-015; docs/17',
  },
  {
    id: 'f-hosts',
    classId: 'F',
    title: 'Real staging hostnames + TLS',
    severity: 'Owner decision',
    role: 'Owner',
    environment: 'Staging',
    status: 'OPEN',
    dependency: 'Owner-supplied hosts/certs',
    milestone: 'OD-07 staging slice',
    evidence: 'docs/47 section 5 F',
  },
] as const;

const CLASS_TOOL_ID: Record<string, string> = {
  A: 'class-a',
  C: 'class-c',
  D: 'class-d',
  E: 'deferred',
  F: 'owner-decisions',
};

const CLASS_ORDER = ['A', 'C', 'D', 'E', 'F'] as const;

function countByClass(classId: string) {
  return READINESS_ROWS.filter((row) => row.classId === classId).length;
}

export function ReadinessWorkspace({ group }: { group: PlatformMenuGroup }) {
  return (
    <div className="ms-plat-panel-stack ms-readiness-page">
      <PlatformDeskCallout className="ms-plat-callout--scope">
        Console view of handbook / docs/47 classes A–F. An outstanding production task is{' '}
        <strong>not</strong> automatically a global application blocker. Update evidence in the
        handbook when status changes — do not treat this page as a second tracker.
      </PlatformDeskCallout>

      <nav className="ms-plat-readiness-nav" aria-label="Readiness sections">
        <a href="#readiness-gates">App gates</a>
        <a href="#readiness-board">Task board</a>
        <a href="#readiness-lanes">Class lanes</a>
        <Link href="/platform/docs" className="ms-plat-readiness-nav-cta">
          Documentation
        </Link>
      </nav>

      <div id="readiness-gates">
        <HostingReadinessPanel
          className="ms-plat-section--after-callout"
          title="Live app gates"
          description="Target A configuration snapshot — not a live server scan or off-host recovery proof."
        />
      </div>

      <PlatformSection
        id="readiness-board"
        title="Canonical task board"
        description="One bounded table — filter mentally by class; evidence paths point to repository docs."
      >
        <PlatformMetricGrid>
          {CLASS_ORDER.map((classId) => {
            const tool = group.tools.find((t) => t.id === CLASS_TOOL_ID[classId]);
            return (
              <PlatformMetricCard
                key={classId}
                label={`Class ${classId}`}
                value={String(countByClass(classId))}
                note={tool?.purpose ?? 'Tracked rows'}
                textValue
              />
            );
          })}
        </PlatformMetricGrid>

        <PlatformTableRegion className="ms-plat-table-region--readiness">
          <table className="ms-plat-table">
            <thead>
              <tr>
                <th scope="col">Class</th>
                <th scope="col">Task</th>
                <th scope="col">Severity</th>
                <th scope="col">Role</th>
                <th scope="col">Environment</th>
                <th scope="col">Status</th>
                <th scope="col">Dependency</th>
              </tr>
            </thead>
            <tbody>
              {READINESS_ROWS.map((row) => (
                <tr key={row.id}>
                  <td>
                    <strong>{row.classId}</strong>
                  </td>
                  <td>
                    <span className="ms-plat-table-primary">{row.title}</span>
                    <span className="ms-plat-table-subline">
                      {row.milestone} · <code>{row.evidence}</code>
                    </span>
                  </td>
                  <td>{row.severity}</td>
                  <td>{row.role}</td>
                  <td>{row.environment}</td>
                  <td>
                    <span className="ms-sg-status">{row.status}</span>
                  </td>
                  <td>{row.dependency}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </PlatformTableRegion>
      </PlatformSection>

      <PlatformSection
        id="readiness-lanes"
        className="ms-plat-section--nested"
        title="Class lanes (catalog)"
        description="How each docs/47 class maps to catalog tools — compact reference, not five full desk panels."
      >
        <div className="ms-plat-readiness-lane-grid">
          {group.tools.map((tool) => (
            <article key={tool.id} className="ms-plat-readiness-lane-card">
              <div className="ms-plat-readiness-lane-head">
                <h3>{tool.title}</h3>
                <ConnectionBadge status={tool.status} />
              </div>
              <p className="ms-plat-readiness-lane-purpose">{tool.purpose}</p>
              {tool.dependency ? (
                <p className="ms-plat-readiness-lane-dep">{tool.dependency}</p>
              ) : null}
            </article>
          ))}
        </div>
      </PlatformSection>
    </div>
  );
}