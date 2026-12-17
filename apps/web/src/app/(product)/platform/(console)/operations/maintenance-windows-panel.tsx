'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { ccGet, ccPost } from '@/lib/platform-cc-api';

type MaintenanceWindow = {
  id: string;
  title: string;
  summary: string;
  status: string;
  startsAt: string;
  endsAt: string;
};

export function MaintenanceWindowsPanel({
  title = 'Maintenance windows',
  hint = 'GET/POST /platform/cc/operations/maintenance — operator announcements, not deploy buttons',
}: {
  title?: string;
  hint?: string;
}) {
  const [windows, setWindows] = useState<MaintenanceWindow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await ccGet<{ windows: MaintenanceWindow[] }>('/operations/maintenance');
      setWindows(data.windows ?? []);
    } catch (e) {
      setWindows(null);
      setError(e instanceof Error ? e.message : 'Load failed');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMsg('');
    const fd = new FormData(e.currentTarget);
    try {
      await ccPost(
        '/operations/maintenance',
        {
          title: fd.get('title'),
          summary: fd.get('summary'),
          status: fd.get('status'),
          startsAt: String(fd.get('startsAt') ?? ''),
          endsAt: String(fd.get('endsAt') ?? ''),
        },
        200,
      );
      setMsg('Window saved.');
      e.currentTarget.reset();
      await load();
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Save failed');
    }
  }

  return (
    <section className="ms-desk-panel ms-sg-panel">
      <header className="ms-desk-panel-head ms-sg-panel-head ms-ov-side-head">
        <div>
          <h2>{title}</h2>
          <p>{hint}</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          Refresh
        </Button>
      </header>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {msg ? <Alert tone="info">{msg}</Alert> : null}
      <form onSubmit={onCreate} className="ms-cc-filters" style={{ marginBottom: '1rem' }}>
        <TextField name="title" label="Title" required />
        <TextField name="summary" label="Summary" />
        <TextField
          name="startsAt"
          label="Starts (ISO)"
          required
          placeholder="2026-12-04T01:00:00.000Z"
        />
        <TextField name="endsAt" label="Ends (ISO)" required placeholder="2026-12-04T03:00:00.000Z" />
        <label className="ms-field">
          <span>Status</span>
          <SelectMenu
            name="status"
            defaultValue="scheduled"
            className="ms-input"
            options={[
              { value: 'scheduled', label: 'Scheduled' },
              { value: 'active', label: 'Active' },
              { value: 'completed', label: 'Completed' },
              { value: 'cancelled', label: 'Cancelled' },
            ]}
          />
        </label>
        <Button type="submit">Save window</Button>
      </form>
      {loading ? <p className="ms-ov-quiet">Loading…</p> : null}
      {windows && windows.length === 0 ? <p className="ms-empty">No maintenance windows yet.</p> : null}
      {windows && windows.length > 0 ? (
        <div className="ms-plat-table-wrap">
          <table className="ms-plat-table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Status</th>
                <th>Starts</th>
                <th>Ends</th>
                <th>Summary</th>
              </tr>
            </thead>
            <tbody>
              {windows.map((w) => (
                <tr key={w.id}>
                  <td>{w.title}</td>
                  <td>
                    <span className="ms-sg-status">{w.status}</span>
                  </td>
                  <td>{new Date(w.startsAt).toLocaleString()}</td>
                  <td>{new Date(w.endsAt).toLocaleString()}</td>
                  <td>{w.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}