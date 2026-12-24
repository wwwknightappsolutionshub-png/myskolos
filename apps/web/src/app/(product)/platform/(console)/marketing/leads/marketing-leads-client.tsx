'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { ccGet } from '@/lib/platform-cc-api';

type LeadRow = {
  id: string;
  emailNormalized: string;
  name: string;
  organisation: string;
  message: string;
  lastInquiryAt: string;
  welcomeEmailLastSentAt: string | null;
};

export function MarketingLeadsClient() {
  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await ccGet('/platform/cc/marketing/leads?limit=100');
      if (!res.ok) {
        setErr('Unable to load marketing leads.');
        return;
      }
      const body = (await res.json()) as { leads?: LeadRow[]; total?: number };
      setLeads(body.leads ?? []);
      setTotal(body.total ?? 0);
    } catch {
      setErr('Unable to load marketing leads.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="ms-desk-panel">
      <header className="ms-desk-panel-head">
        <h2>Marketing leads</h2>
        <p className="ms-ov-quiet">
          Inquiries from the public marketing contact form ({total} total
          {total > 100 ? ', showing latest 100' : ''}).
        </p>
      </header>
      {err ? <Alert tone="error">{err}</Alert> : null}
      {loading ? <p className="ms-ov-quiet">Loading…</p> : null}
      {!loading && leads.length === 0 ? (
        <p className="ms-empty">No leads yet.</p>
      ) : null}
      {!loading && leads.length > 0 ? (
        <div className="ms-table-scroll">
          <table className="ms-table ms-table--compact">
            <thead>
              <tr>
                <th scope="col">Last inquiry</th>
                <th scope="col">Name</th>
                <th scope="col">Email</th>
                <th scope="col">Organisation</th>
                <th scope="col">Welcome email</th>
                <th scope="col">
                  <span className="ms-sr-only">Message</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {leads.map((lead) => {
                const expanded = expandedId === lead.id;
                return (
                  <Fragment key={lead.id}>
                    <tr>
                      <td>{new Date(lead.lastInquiryAt).toLocaleString()}</td>
                      <td>{lead.name}</td>
                      <td>
                        <a href={`mailto:${lead.emailNormalized}`}>{lead.emailNormalized}</a>
                      </td>
                      <td>{lead.organisation}</td>
                      <td>
                        {lead.welcomeEmailLastSentAt
                          ? new Date(lead.welcomeEmailLastSentAt).toLocaleString()
                          : '—'}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="ms-btn ms-btn--ghost ms-btn--compact"
                          onClick={() => setExpandedId(expanded ? null : lead.id)}
                          aria-expanded={expanded}
                        >
                          {expanded ? 'Hide message' : 'View message'}
                        </button>
                      </td>
                    </tr>
                    {expanded ? (
                      <tr key={`${lead.id}-msg`}>
                        <td colSpan={6}>
                          <p className="ms-ov-quiet" style={{ whiteSpace: 'pre-wrap' }}>
                            {lead.message}
                          </p>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}