'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { DashBoard } from '@/components/dash/DashLayout';

type Announcement = {
  id: string;
  announcementNumber: string;
  title: string;
  body: string;
  status: string;
  audienceType: string;
  className: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  expiresAt: string | null;
};

export function AnnouncementDetailClient({
  canManage,
  initial,
}: {
  canManage: boolean;
  initial: Announcement;
}) {
  const router = useRouter();
  const [record, setRecord] = useState(initial);
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function saveDraft(e: FormEvent) {
    e.preventDefault();
    if (!canManage || record.status !== 'draft') return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi(`/announcements/${record.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title, body }),
    });
    const data = (await res.json()) as { announcement?: Announcement; code?: string };
    setBusy(false);
    if (!res.ok || !data.announcement) {
      setError(data.code ?? 'Draft was not updated.');
      return;
    }
    setRecord(data.announcement);
    setMessage('Draft updated. Status can only change through Publish or Archive.');
    router.refresh();
  }

  async function transition(path: 'publish' | 'archive', success: string) {
    if (!canManage) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await browserApi(`/announcements/${record.id}/${path}`, { method: 'POST' });
    const data = (await res.json()) as { announcement?: Announcement; code?: string };
    setBusy(false);
    if (!res.ok || !data.announcement) {
      setError(data.code ?? 'Announcement was not updated.');
      return;
    }
    setRecord(data.announcement);
    setTitle(data.announcement.title);
    setBody(data.announcement.body);
    setMessage(success);
    router.refresh();
  }

  return (
    <div className="ms-mod" data-hydrated="true">
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}
      {message ? <Alert role="status">{message}</Alert> : null}

      <DashBoard title="Notice" subtitle={`${record.audienceType}${record.className ? ` · ${record.className}` : ''}`}>
        <dl className="ms-ov-email">
          <div>
            <dt>Number</dt>
            <dd>{record.announcementNumber}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              <span className="ms-sg-status">{record.status}</span>
            </dd>
          </div>
          {record.publishedAt ? (
            <div>
              <dt>Published</dt>
              <dd>{record.publishedAt}</dd>
            </div>
          ) : null}
          {record.archivedAt ? (
            <div>
              <dt>Archived</dt>
              <dd>{record.archivedAt}</dd>
            </div>
          ) : null}
        </dl>
        <p style={{ whiteSpace: 'pre-wrap' }}>{record.body}</p>
      </DashBoard>

      {canManage && record.status === 'draft' ? (
        <DashBoard title="Edit draft" subtitle="Hidden until you publish">
          <form onSubmit={saveDraft} className="ms-staff-form">
            <TextField
              id="ann-edit-title"
              label="Announcement title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              disabled={busy}
            />
            <label className="ms-staff-select" htmlFor="ann-edit-body">
              Announcement body
              <textarea
                id="ann-edit-body"
                className="ms-input"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                required
                disabled={busy}
                rows={5}
                style={{ minHeight: '8rem', fontWeight: 400 }}
              />
            </label>
            <div className="ms-staff-actions">
              <Button type="submit" disabled={busy}>
                Save draft changes
              </Button>
            </div>
          </form>
        </DashBoard>
      ) : null}

      {canManage ? (
        <DashBoard
          title="Lifecycle"
          subtitle="Status is not accepted from a form field. Publish and archive are explicit actions."
        >
          <div className="ms-staff-actions">
            {record.status === 'draft' ? (
              <Button
                type="button"
                disabled={busy}
                onClick={() =>
                  void transition(
                    'publish',
                    `Published ${record.announcementNumber}. Recipients can now see it.`,
                  )
                }
              >
                Publish announcement
              </Button>
            ) : null}
            {record.status !== 'archived' ? (
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void transition(
                    'archive',
                    `Archived ${record.announcementNumber}. Recipients no longer see it.`,
                  )
                }
              >
                Archive announcement
              </Button>
            ) : null}
          </div>
        </DashBoard>
      ) : null}
    </div>
  );
}
