'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { ccGet, ccPost } from '@/lib/platform-cc-api';

type Drill = {
  id: string;
  backupSetId: string | null;
  drilledAt: string;
  result: string;
  rpoMinutes: number | null;
  rtoMinutes: number | null;
  notes: string;
  actorEmail: string | null;
};

const RESULTS = ['not_run', 'pass', 'partial', 'fail'] as const;

export function RestoreDrillsPanel() {
  const [drills, setDrills] = useState<Drill[]>([]);
  const [scopeNote, setScopeNote] = useState('');
  const [result, setResult] = useState<(typeof RESULTS)[number]>('not_run');
  const [rpoMinutes, setRpoMinutes] = useState('');
  const [rtoMinutes, setRtoMinutes] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await ccGet<{ scopeNote: string; drills: Drill[] }>('/restore-drills');
      setScopeNote(data.scopeNote);
      setDrills(data.drills);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load restore drills');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await ccPost(
        '/restore-drills',
        {
          result,
          rpoMinutes: rpoMinutes.trim() === '' ? null : Number(rpoMinutes),
          rtoMinutes: rtoMinutes.trim() === '' ? null : Number(rtoMinutes),
          notes,
        },
        201,
      );
      setNotes('');
      setRpoMinutes('');
      setRtoMinutes('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record the drill');
    } finally {
      setSaving(false);
    }
  }

  if (loading && drills.length === 0 && !error) {
    return <p className="ms-cc-freshness">Loading restore-drill history…</p>;
  }

  return (
    <div className="ms-restore-drills-panel">
      {error ? (
        <Alert tone="danger">
          <strong>Error</strong>
          <p>{error}</p>
        </Alert>
      ) : null}
      {scopeNote ? <p className="ms-desk-note">{scopeNote}</p> : null}

      <section className="ms-an-card" aria-labelledby="drill-record-heading">
        <header className="ms-an-card-head">
          <h2 id="drill-record-heading">Record a lab drill</h2>
          <p>This saves a note. It does not restore a database.</p>
        </header>
        <form onSubmit={(e) => void save(e)}>
          <label className="ms-label" htmlFor="drill-result">
            Result
          </label>
          <SelectMenu id="drill-result" className="ms-input" value={result} onChange={(v) => setResult(v as (typeof RESULTS)[number])} options={[...RESULTS.map((value) => ({ value: String(value), label: value }))]} />
          <div style={{ marginTop: '0.75rem' }}>
            <TextField
              name="rpoMinutes"
              label="RPO minutes (optional)"
              hint="How many minutes of recent data this lab drill treated as acceptable to lose."
              value={rpoMinutes}
              onChange={(e) => setRpoMinutes(e.target.value)}
              inputMode="numeric"
            />
          </div>
          <div style={{ marginTop: '0.75rem' }}>
            <TextField
              name="rtoMinutes"
              label="RTO minutes (optional)"
              hint="How many minutes this lab drill took before the copy was usable."
              value={rtoMinutes}
              onChange={(e) => setRtoMinutes(e.target.value)}
              inputMode="numeric"
            />
          </div>
          <div style={{ marginTop: '0.75rem' }}>
            <TextField
              name="notes"
              label="Notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          <p style={{ marginTop: '0.75rem' }}>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save lab note'}
            </Button>
          </p>
        </form>
      </section>

      <section className="ms-an-card ms-an-card--wide" aria-labelledby="drill-history-heading">
        <header className="ms-an-card-head">
          <h2 id="drill-history-heading">History</h2>
        </header>
        {drills.length === 0 ? (
          <p className="ms-an-empty">No lab drills recorded.</p>
        ) : (
          <div className="ms-cc-table-wrap">
            <table className="ms-cc-table">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Result</th>
                  <th scope="col">RPO min</th>
                  <th scope="col">RTO min</th>
                  <th scope="col">Recorded by</th>
                  <th scope="col">Notes</th>
                </tr>
              </thead>
              <tbody>
                {drills.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <time dateTime={d.drilledAt}>{d.drilledAt}</time>
                    </td>
                    <td>{d.result}</td>
                    <td>{d.rpoMinutes ?? '—'}</td>
                    <td>{d.rtoMinutes ?? '—'}</td>
                    <td>{d.actorEmail ?? '—'}</td>
                    <td>{d.notes || '—'}</td>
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
