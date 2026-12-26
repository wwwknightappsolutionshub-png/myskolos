'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { ccGet, ccPost } from '@/lib/platform-cc-api';
import { PlatformDeskDisclosure, PlatformSection, PlatformTableRegion } from '../platform-desk';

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
  hint = 'Operator announcements shown on the ops desk — not deploy or rollback controls.',
  className,
}: {
  title?: string;
  hint?: string;
  className?: string;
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
    <PlatformSection
      className={['ms-plat-maintenance-panel', className].filter(Boolean).join(' ')}
      title={title}
      description={hint}
      actions={
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </Button>
      }
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {msg ? <Alert tone="info">{msg}</Alert> : null}
      {loading && !windows ? <p className="ms-ov-quiet">Loading maintenance windows…</p> : null}

      {windows && windows.length > 0 ? (
        <PlatformTableRegion className="ms-plat-table-region--above-form">
          <table className="ms-plat-table">
            <thead>
              <tr>
                <th scope="col">Title</th>
                <th scope="col">Status</th>
                <th scope="col">Starts</th>
                <th scope="col">Ends</th>
                <th scope="col">Summary</th>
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
                  <td>{w.summary || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </PlatformTableRegion>
      ) : windows && windows.length === 0 ? (
        <p className="ms-empty ms-flags-empty">No maintenance windows yet.</p>
      ) : null}

      <PlatformDeskDisclosure className="ms-plat-disclosure--create" summary="Schedule a window">
        <p className="ms-plat-disclosure-lead">
          Announces planned or active work to operators. Times must be UTC in ISO format (for example{' '}
          <code>2026-12-04T01:00:00.000Z</code>).
        </p>
        <form onSubmit={onCreate} className="ms-plat-maintenance-form">
          <TextField name="title" label="Title" required />
          <TextField name="summary" label="Summary" />
          <div className="ms-plat-form-grid ms-plat-form-grid--maintenance-dates">
            <TextField
              name="startsAt"
              label="Starts (UTC)"
              required
              placeholder="2026-12-04T01:00:00.000Z"
            />
            <TextField
              name="endsAt"
              label="Ends (UTC)"
              required
              placeholder="2026-12-04T03:00:00.000Z"
            />
          </div>
          <div className="ms-field ms-plat-maintenance-status">
            <span className="ms-label" id="maint-status-label">
              Status
            </span>
            <SelectMenu
              name="status"
              defaultValue="scheduled"
              aria-labelledby="maint-status-label"
              options={[
                { value: 'scheduled', label: 'Scheduled' },
                { value: 'active', label: 'Active' },
                { value: 'completed', label: 'Completed' },
                { value: 'cancelled', label: 'Cancelled' },
              ]}
            />
          </div>
          <div className="ms-plat-form-actions ms-plat-form-actions--compact">
            <Button type="submit">Save window</Button>
          </div>
        </form>
      </PlatformDeskDisclosure>
    </PlatformSection>
  );
}