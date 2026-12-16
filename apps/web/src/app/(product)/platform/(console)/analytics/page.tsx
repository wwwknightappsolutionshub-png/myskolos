import { AnalyticsDashboard } from './analytics-dashboard';

export const dynamic = 'force-dynamic';

/**
 * User Monitor & Analytics — live control-plane aggregates only.
 * No fabricated login/API trend charts.
 */
export default function PlatformAnalyticsPage() {
  const loadedAt = new Date().toISOString();

  return (
    <div className="ms-ov ms-cc-page ms-analytics-page">
      <header className="ms-cc-page-head">
        <div className="ms-cc-page-head-copy">
          <p className="ms-cc-kicker">School network</p>
          <h1 className="ms-display">Analytics</h1>
          <p>
            Authorised control-plane aggregates with live charts. This page does not invent usage
            series or expose passwords. API activity uses audit/session/worker tables, not APM.
          </p>
          <p className="ms-cc-freshness">
            Page shell <time dateTime={loadedAt}>{loadedAt}</time> · Local Target A (synthetic)
          </p>
        </div>
        <div className="ms-cc-page-actions">
          <a className="ms-cc-page-btn" href="/platform/analytics/api-usage">
            API activity
          </a>
          <a className="ms-cc-page-btn" href="/platform/security-audit">
            Security audit
          </a>
          <a className="ms-cc-page-btn ms-cc-page-btn--primary" href="/platform/schools">
            Schools
          </a>
        </div>
      </header>

      <AnalyticsDashboard />
    </div>
  );
}
