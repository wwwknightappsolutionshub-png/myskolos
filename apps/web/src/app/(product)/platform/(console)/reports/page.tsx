import { ReportsDashboard } from './reports-dashboard';

export const dynamic = 'force-dynamic';

/**
 * Reports & Exports — live control-plane report pack with charts.
 * Aggregates only; no tenant pupil/finance export from this surface.
 */
export default function PlatformReportsPage() {
  const loadedAt = new Date().toISOString();

  return (
    <div className="ms-ov ms-cc-page ms-reports-page">
      <header className="ms-cc-page-head">
        <div className="ms-cc-page-head-copy">
          <p className="ms-cc-kicker">Governance</p>
          <h1 className="ms-display">Reports</h1>
          <p>
            Platform-level report pack from live control-plane queries. Aggregates only — no school
            pupil or finance export here.
          </p>
          <p className="ms-cc-freshness">
            Page shell <time dateTime={loadedAt}>{loadedAt}</time> · Local Target A (synthetic)
          </p>
        </div>
        <div className="ms-cc-page-actions">
          <a className="ms-cc-page-btn" href="/platform/reports/lifecycle">
            Lifecycle export
          </a>
          <a className="ms-cc-page-btn" href="/platform/reports/security-trends">
            Security trends
          </a>
          <a className="ms-cc-page-btn ms-cc-page-btn--primary" href="/platform/analytics">
            Analytics
          </a>
        </div>
      </header>

      <ReportsDashboard />
    </div>
  );
}
