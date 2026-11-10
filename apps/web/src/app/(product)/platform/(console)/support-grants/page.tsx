import { Suspense } from 'react';
import { fetchPlatformMe } from '@/lib/platform-session';
import { SupportGrantsPanel } from './support-grants-panel';

export const dynamic = 'force-dynamic';

/**
 * Support access & break-glass (OD-13 / ADR-008).
 * Unified control-plane workspace — dual-control grants, not school pupil data.
 */
export default async function PlatformSupportGrantsPage() {
  const me = await fetchPlatformMe();
  const loadedAt = new Date().toISOString();

  return (
    <div className="ms-ov ms-cc-page ms-sg-page">
      <header className="ms-cc-page-head">
        <div className="ms-cc-page-head-copy">
          <p className="ms-cc-kicker">Access control</p>
          <h1 className="ms-display">Support grants</h1>
          <p>
            Time-boxed, dual-control access to one school at a time. Default deny — approve,
            expire, or revoke with audit. Break-glass needs independent retrospective review.
          </p>
          <p className="ms-cc-freshness">
            Snapshot loaded <time dateTime={loadedAt}>{loadedAt}</time> · Local Target A (synthetic)
          </p>
        </div>
        <div className="ms-cc-page-actions">
          <a className="ms-cc-page-btn" href="/platform/security-audit">
            Security audit
          </a>
          <a className="ms-cc-page-btn ms-cc-page-btn--primary" href="/platform/schools">
            Schools
          </a>
        </div>
      </header>

      <Suspense fallback={<p className="ms-ov-quiet">Loading support grants…</p>}>
        <SupportGrantsPanel currentAccountId={me?.accountId ?? ''} />
      </Suspense>
    </div>
  );
}
