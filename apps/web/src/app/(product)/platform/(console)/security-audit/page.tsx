import {
  CONNECTION_STATUS_LABEL,
  countToolsByStatus,
  getPlatformMenuGroup,
  type ConnectionStatus,
} from '@/lib/platform-control-centre';
import { ConnectionBadge, ToolCard } from '../cc-components';
import { LiveAuditPanel } from '../cc-live-panels';

export const dynamic = 'force-dynamic';

/**
 * Security & Audit — investigation desk.
 * Live rows come from audit_events; empty means no matches, not “all clear”.
 */
export default function PlatformSecurityAuditPage() {
  const group = getPlatformMenuGroup('security-audit')!;
  const counts = countToolsByStatus(group);
  const deferredTools = group.tools.filter(
    (t) => t.status === 'NOT_CONNECTED' || t.status === 'DEFERRED' || t.status === 'RESTRICTED',
  );
  const investigation = group.tools.find((t) => t.id === 'investigation');
  const loadedAt = new Date().toISOString();

  const statusOrder: ConnectionStatus[] = [
    'CONNECTED',
    'PARTIALLY_CONNECTED',
    'NOT_CONNECTED',
    'RESTRICTED',
    'DEFERRED',
  ];

  return (
    <div className="ms-ov ms-cc-page ms-desk-page ms-audit">
      <header className="ms-cc-page-head">
        <div className="ms-cc-page-head-copy">
          <p className="ms-cc-kicker">Security &amp; trust</p>
          <h1 className="ms-display">Security &amp; audit</h1>
          <p>
            Browse control-plane audit events. An empty list means no matching rows — not a fabricated
            all-clear. Grant decisions stay on Support access.
          </p>
          <p className="ms-cc-freshness">
            Snapshot <time dateTime={loadedAt}>{loadedAt}</time> · Local Target A (synthetic)
          </p>
        </div>
        <div className="ms-cc-page-actions">
          <a className="ms-cc-page-btn" href="/platform/security-audit/denials">
            Denials &amp; grants
          </a>
          <a className="ms-cc-page-btn" href="/platform/security-audit/history">
            Operator audit history
          </a>
          <a className="ms-cc-page-btn" href="/platform/support-grants">
            Support grants
          </a>
          <a className="ms-cc-page-btn ms-cc-page-btn--primary" href="/platform/readiness">
            Readiness
          </a>
        </div>
      </header>

      <section className="ms-cc-pulse" aria-label="Tool coverage">
        {statusOrder.map((key) =>
          counts[key] > 0 ? (
            <div key={key} className="ms-cc-pulse-item">
              <span className="ms-cc-pulse-label">{CONNECTION_STATUS_LABEL[key]}</span>
              <strong className="ms-cc-pulse-value">{counts[key]}</strong>
              <span className="ms-cc-pulse-note">catalog tools</span>
            </div>
          ) : null,
        )}
      </section>

      <p className="ms-desk-note" role="note">
        Live viewer shows the newest control-plane audit events (10 per page). Auth-denial SIEM and
        investigation cases are not connected yet — see coverage gaps below.
      </p>

      <div className="ms-desk-layout ms-desk-layout--solo">
        <div className="ms-desk-main">
          <LiveAuditPanel
            title="All audit events"
            hint="Newest control-plane actions · 10 per page · refresh to re-query"
            showAllLink={false}
            pageSize={10}
          />
          <LiveAuditPanel
            actionPrefix="support_grant"
            title="Support-grant & break-glass"
            hint="Filtered to support_grant* actions · 10 per page"
            showAllLink={false}
            pageSize={10}
          />
          {investigation ? <ToolCard tool={investigation} /> : null}
        </div>
      </div>

      <footer className="ms-desk-foot" aria-label="Audit context">
        <section className="ms-desk-foot-card">
          <header className="ms-desk-foot-head">
            <h2>Coverage gaps</h2>
            <p>Honest catalog — not live feeds</p>
          </header>
          {deferredTools.length === 0 ? (
            <p className="ms-audit-muted">No deferred/gap tools in this catalog.</p>
          ) : (
            <ul className="ms-desk-gap-grid">
              {deferredTools.map((tool) => (
                <li key={tool.id}>
                  <div className="ms-desk-gap-top">
                    <strong>{tool.title}</strong>
                    <ConnectionBadge status={tool.status} />
                  </div>
                  <span>{tool.dependency ?? tool.purpose}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="ms-desk-foot-card">
          <header className="ms-desk-foot-head">
            <h2>Related destinations</h2>
            <p>Operator jumps</p>
          </header>
          <div className="ms-desk-dest-cols">
            <div className="ms-desk-dest-col">
              <h3>Access</h3>
              <ul className="ms-desk-dest-links">
                <li>
                  <a href="/platform/support-grants">Support grants</a>
                </li>
                <li>
                  <a href="/platform/users">Platform users</a>
                </li>
              </ul>
            </div>
            <div className="ms-desk-dest-col">
              <h3>Run</h3>
              <ul className="ms-desk-dest-links">
                <li>
                  <a href="/platform/operations">Operations</a>
                </li>
                <li>
                  <a href="/platform/readiness">Readiness</a>
                </li>
              </ul>
            </div>
            <div className="ms-desk-dest-col">
              <h3>Network</h3>
              <ul className="ms-desk-dest-links">
                <li>
                  <a href="/platform/schools">Schools</a>
                </li>
                <li>
                  <a href="/platform/analytics">Analytics</a>
                </li>
              </ul>
            </div>
          </div>
        </section>
      </footer>
    </div>
  );
}
