import { getPlatformMenuGroup } from '@/lib/platform-control-centre';
import { PlatformModuleShell, ToolCard } from '../cc-components';
import { HostingReadinessPanel } from '../hosting-readiness-panel';

export const dynamic = 'force-dynamic';

/**
 * Operational readiness view sourced from docs/47 classes � not a parallel tracker.
 * Statuses here summarise the canonical hub; update docs/47 when evidence changes.
 */
const READINESS_ROWS = [
  {
    id: 'a-staging',
    classId: 'A',
    title: 'Restricted staging security profile',
    severity: 'High',
    role: 'Owner + platform ops',
    environment: 'Staging',
    status: 'PARTIAL',
    dependency: 'Owner ack + live host / TLS evidence',
    milestone: 'docs/47 �6 #1',
    evidence: 'docs/47; infra/deploy/restricted-staging-security-profile.md' },
  {
    id: 'c-nav',
    classId: 'C',
    title: 'Platform Control Centre full menu surfaces',
    severity: 'Medium',
    role: 'Platform engineering',
    environment: 'Local Target A',
    status: 'IN PROGRESS ? verify this release',
    dependency: 'Honest connection labels; backend integrations remain finite follow-ups',
    milestone: 'This UI milestone',
    evidence: 'apps/web platform/(console); docs/47 �8' },
  {
    id: 'c-email-proof',
    classId: 'C',
    title: 'Email provider mode / SMTP dashboard vendor proof',
    severity: 'Medium',
    role: 'Platform ops',
    environment: 'Local / staging lab',
    status: 'PASS (lab Wave 6)',
    dependency: 'Lab outbox ≠ live mailbox',
    milestone: 'docs/47 class C',
    evidence: '/platform/email Outbox; wave6-email e2e' },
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
    evidence: 'docs/12, docs/32, docs/33' },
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
    evidence: 'docs/47 class D/F' },
  {
    id: 'e-p1',
    classId: 'E',
    title: 'P1 modules (payments, AI, Result PIN, �)',
    severity: 'Low for Target A',
    role: 'Product',
    environment: 'Later phase',
    status: 'DEFERRED-APPROVED',
    dependency: 'ADR-015 later-phase gate',
    milestone: 'P1',
    evidence: 'ADR-015; docs/17' },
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
    evidence: 'docs/47 �5 F' },
] as const;

export default function PlatformReadinessPage() {
  const group = getPlatformMenuGroup('readiness')!;

  return (
    <PlatformModuleShell group={group}>
      <HostingReadinessPanel />
      <p className="ms-cc-note">
        Authoritative status remains <code>docs/47-single-source-of-truth.md</code>. An outstanding
        production task is <strong>not</strong> automatically a global application blocker.
      </p>
      {group.tools.map((tool) => (
        <ToolCard key={tool.id} tool={tool} />
      ))}
      <section className="ms-sg-panel" aria-labelledby="readiness-table-heading">
        <header className="ms-sg-panel-head">
          <h2 id="readiness-table-heading">Task board (canonical summary)</h2>
          <p>Class � severity � environment � dependency � evidence</p>
        </header>
        <div className="ms-plat-table-wrap">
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
                <th scope="col">Milestone</th>
                <th scope="col">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {READINESS_ROWS.map((row) => (
                <tr key={row.id}>
                  <td>
                    <strong>{row.classId}</strong>
                  </td>
                  <td>{row.title}</td>
                  <td>{row.severity}</td>
                  <td>{row.role}</td>
                  <td>{row.environment}</td>
                  <td>
                    <span className="ms-sg-status">{row.status}</span>
                  </td>
                  <td>{row.dependency}</td>
                  <td>{row.milestone}</td>
                  <td>
                    <code>{row.evidence}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </PlatformModuleShell>
  );
}
