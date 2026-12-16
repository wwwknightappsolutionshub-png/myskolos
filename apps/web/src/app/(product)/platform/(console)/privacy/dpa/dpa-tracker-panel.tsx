'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { ccGet, ccPost } from '@/lib/platform-cc-api';

type FollowUp = 'not_started' | 'copy_requested' | 'copy_sent' | 'blocked';

type School = {
  tenantId: string;
  slug: string;
  displayName: string;
  lifecycleState: string;
  followUp: FollowUp;
  note: string;
  updatedAt: string | null;
};

type Tracker = {
  generatedAt: string;
  artefact: {
    evidenceRef: string;
    artefactStatus: string;
    legalClaim: string;
    publicWeb: string;
    targetB: string;
    scopeNote: string;
  };
  counts: Record<FollowUp, number>;
  schools: School[];
};

const FOLLOW_UP_LABEL: Record<FollowUp, string> = {
  not_started: 'Not started',
  copy_requested: 'Copy requested',
  copy_sent: 'Copy sent for records',
  blocked: 'Blocked',
};

export function DpaTrackerPanel() {
  const [tracker, setTracker] = useState<Tracker | null>(null);
  const [q, setQ] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [followUp, setFollowUp] = useState<FollowUp>('copy_requested');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    try {
      const data = await ccGet<{ tracker: Tracker }>(`/privacy/dpa?${params}`);
      setTracker(data.tracker);
      setTenantId((current) => current || data.tracker.schools[0]?.tenantId || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load DPA follow-up');
    } finally {
      setLoading(false);
    }
  }, [q]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!tenantId) return;
    setSaving(true);
    setError(null);
    try {
      await ccPost('/privacy/dpa', { tenantId, followUp, note });
      setNote('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save follow-up');
    } finally {
      setSaving(false);
    }
  }

  if (loading && !tracker) {
    return <p className="ms-cc-freshness">Loading DPA follow-up…</p>;
  }

  const counts = tracker?.counts;

  return (
    <div className="ms-dpa-tracker-panel">
      {error ? (
        <Alert tone="danger">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}
      {tracker ? <p className="ms-desk-note">{tracker.artefact.scopeNote}</p> : null}
      <p className="ms-cc-freshness">
        Artefact <code>{tracker?.artefact.evidenceRef}</code> · status{' '}
        {tracker?.artefact.artefactStatus} · legal claim {tracker?.artefact.legalClaim} · public web{' '}
        {tracker?.artefact.publicWeb} · live-data go {tracker?.artefact.targetB}
      </p>

      <section className="ms-an-kpis" aria-label="Follow-up counts on this page">
        {(Object.keys(FOLLOW_UP_LABEL) as FollowUp[]).map((key) => (
          <article className="ms-an-kpi" key={key}>
            <span className="ms-an-kpi-label">{FOLLOW_UP_LABEL[key]}</span>
            <strong className="ms-an-kpi-value">{counts?.[key] ?? 0}</strong>
          </article>
        ))}
      </section>

      <section className="ms-an-card" aria-labelledby="dpa-filter-heading">
        <header className="ms-an-card-head">
          <h2 id="dpa-filter-heading">Find a school</h2>
        </header>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void load();
          }}
        >
          <TextField
            name="q"
            label="Slug or school name"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoComplete="off"
          />
          <p className="ms-cc-page-actions" style={{ marginTop: '0.75rem' }}>
            <Button type="submit" variant="secondary" disabled={loading}>
              {loading ? 'Refreshing…' : 'Apply'}
            </Button>
            <a className="ms-cc-page-btn" href="/api/v1/platform/cc/privacy/dpa.csv">
              Download CSV
            </a>
          </p>
        </form>
      </section>

      <section className="ms-an-card" aria-labelledby="dpa-save-heading">
        <header className="ms-an-card-head">
          <h2 id="dpa-save-heading">Record follow-up</h2>
          <p>Sending a copy for the school’s file does not make the draft a signed agreement.</p>
        </header>
        <form onSubmit={(e) => void save(e)}>
          <label className="ms-label" htmlFor="dpa-school">
            School
          </label>
          <SelectMenu id="dpa-school" className="ms-input" value={tenantId} onChange={setTenantId} options={[...(tracker?.schools ?? []).map((s) => ({ value: String(s.tenantId), label: `${s.displayName} (${s.slug})` }))]} />
          <label className="ms-label" htmlFor="dpa-follow" style={{ marginTop: '0.75rem' }}>
            Follow-up
          </label>
          <SelectMenu id="dpa-follow" className="ms-input" value={followUp} onChange={(v) => setFollowUp(v as FollowUp)} options={[...(Object.keys(FOLLOW_UP_LABEL) as FollowUp[]).map((key) => ({ value: String(key), label: FOLLOW_UP_LABEL[key] }))]} />
          <div style={{ marginTop: '0.75rem' }}>
            <TextField
              name="note"
              label="Note (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <p style={{ marginTop: '0.75rem' }}>
            <Button type="submit" disabled={saving || !tenantId}>
              {saving ? 'Saving…' : 'Save follow-up'}
            </Button>
          </p>
        </form>
      </section>

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="dpa-rows-heading">
        <header className="ms-an-card-head">
          <h2 id="dpa-rows-heading">Schools</h2>
        </header>
        {(tracker?.schools.length ?? 0) === 0 ? (
          <p className="ms-an-empty">No schools match this filter.</p>
        ) : (
          <div className="ms-cc-table-wrap">
            <table className="ms-cc-table">
              <thead>
                <tr>
                  <th scope="col">School</th>
                  <th scope="col">Lifecycle</th>
                  <th scope="col">Follow-up</th>
                  <th scope="col">Note</th>
                  <th scope="col">Updated</th>
                </tr>
              </thead>
              <tbody>
                {(tracker?.schools ?? []).map((s) => (
                  <tr key={s.tenantId}>
                    <td>
                      {s.displayName} <code>{s.slug}</code>
                    </td>
                    <td>{s.lifecycleState}</td>
                    <td>{FOLLOW_UP_LABEL[s.followUp]}</td>
                    <td>{s.note || '—'}</td>
                    <td>{s.updatedAt ? <time dateTime={s.updatedAt}>{s.updatedAt}</time> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
