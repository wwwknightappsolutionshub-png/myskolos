'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';
import {
  PlatformDeskCallout,
  PlatformDeskCategory,
  PlatformDeskDisclosure,
} from '../../platform-desk';

type Denials = {
  generatedAt: string;
  scopeNote: string;
  fleet: { failedAttempts24h: number; grantEvents24h: number; anomalies: number };
  failedAttempts: Array<{
    id: string;
    clientIp: string;
    endpoint: string;
    createdAt: string;
  }>;
  grantEvents: Array<{
    id: string;
    action: string;
    outcome: string;
    tenantId: string | null;
    actorId: string | null;
    createdAt: string;
  }>;
  auditDenials: Array<{
    id: string;
    action: string;
    outcome: string;
    createdAt: string;
  }>;
  anomalies: Array<{
    clientIp: string;
    endpoint: string;
    failures: number;
    windowMinutes: number;
  }>;
};

export function SecurityDenialsPanel() {
  const [denials, setDenials] = useState<Denials | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await ccGet<{ denials: Denials }>('/security/denials');
      setDenials(data.denials);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load denials');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !denials) {
    return <p className="ms-cc-freshness">Loading denial desk…</p>;
  }

  return (
    <div className="ms-denials-panel ms-plat-desk-stack">
      {error ? (
        <Alert tone="error">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}
      {denials ? <PlatformDeskCallout>{denials.scopeNote}</PlatformDeskCallout> : null}

      <PlatformDeskCategory title="Last 24 hours" description="Platform control-plane only — school-login denials stay in tenant DBs">
        <p className="ms-cc-page-actions">
          <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        </p>
        <dl className="ms-desk-profile-grid">
          <div className="ms-desk-metric">
            <dt>Failed platform attempts</dt>
            <dd>{denials?.fleet.failedAttempts24h ?? 0}</dd>
          </div>
          <div className="ms-desk-metric">
            <dt>Grant audit events</dt>
            <dd>{denials?.fleet.grantEvents24h ?? 0}</dd>
          </div>
          <div className="ms-desk-metric">
            <dt>Burst flags</dt>
            <dd>{denials?.fleet.anomalies ?? 0}</dd>
          </div>
        </dl>
      </PlatformDeskCategory>

      <PlatformDeskDisclosure summary="Session burst flags">
        <section className="ms-an-card ms-an-card--wide" aria-labelledby="denials-anom-heading">
          <header className="ms-an-card-head">
            <h2 id="denials-anom-heading">Session burst flags</h2>
          </header>
          <PlatformDeskCallout>
            Threshold: 5 or more failed attempts from one IP and endpoint in 15 minutes. Not machine
            learning.
          </PlatformDeskCallout>
          <div className="ms-cc-table-wrap">
            <table className="ms-cc-table">
              <thead>
                <tr>
                  <th scope="col">IP</th>
                  <th scope="col">Endpoint</th>
                  <th scope="col">Failures</th>
                </tr>
              </thead>
              <tbody>
                {(denials?.anomalies ?? []).map((a) => (
                  <tr key={`${a.clientIp}-${a.endpoint}`}>
                    <td>
                      <code>{a.clientIp}</code>
                    </td>
                    <td>{a.endpoint}</td>
                    <td>
                      {a.failures} / {a.windowMinutes} min
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </PlatformDeskDisclosure>

      <PlatformDeskDisclosure summary="Failed platform auth attempts">
        <section className="ms-an-card ms-an-card--wide" aria-labelledby="denials-fail-heading">
          <header className="ms-an-card-head">
            <h2 id="denials-fail-heading">Failed platform auth attempts</h2>
          </header>
          <div className="ms-cc-table-wrap">
            <table className="ms-cc-table">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">IP</th>
                  <th scope="col">Endpoint</th>
                </tr>
              </thead>
              <tbody>
                {(denials?.failedAttempts ?? []).map((a) => (
                  <tr key={a.id}>
                    <td>{new Date(a.createdAt).toLocaleString()}</td>
                    <td>
                      <code>{a.clientIp}</code>
                    </td>
                    <td>{a.endpoint}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </PlatformDeskDisclosure>

      <PlatformDeskDisclosure summary="Support-grant &amp; break-glass history">
        <section className="ms-an-card ms-an-card--wide" aria-labelledby="denials-grant-heading">
          <header className="ms-an-card-head">
            <h2 id="denials-grant-heading">Support-grant &amp; break-glass history</h2>
          </header>
          <div className="ms-cc-table-wrap">
            <table className="ms-cc-table">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Action</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Actor</th>
                </tr>
              </thead>
              <tbody>
                {(denials?.grantEvents ?? []).map((g) => (
                  <tr key={g.id}>
                    <td>{new Date(g.createdAt).toLocaleString()}</td>
                    <td>
                      <code>{g.action}</code>
                    </td>
                    <td>{g.outcome}</td>
                    <td>
                      <code>{g.actorId ? g.actorId.slice(0, 8) : '—'}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </PlatformDeskDisclosure>

      <PlatformDeskDisclosure summary="Failed / denied audit outcomes">
        <section className="ms-an-card ms-an-card--wide" aria-labelledby="denials-audit-heading">
          <header className="ms-an-card-head">
            <h2 id="denials-audit-heading">Failed / denied audit outcomes</h2>
          </header>
          <div className="ms-cc-table-wrap">
            <table className="ms-cc-table">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Action</th>
                  <th scope="col">Outcome</th>
                </tr>
              </thead>
              <tbody>
                {(denials?.auditDenials ?? []).map((g) => (
                  <tr key={g.id}>
                    <td>{new Date(g.createdAt).toLocaleString()}</td>
                    <td>
                      <code>{g.action}</code>
                    </td>
                    <td>{g.outcome}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </PlatformDeskDisclosure>
    </div>
  );
}