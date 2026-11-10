'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { DashBoard } from '@/components/dash/DashLayout';
import { PushOptIn } from './push-opt-in';

type Notification = {
  id: string;
  kind: string;
  title: string;
  body: string;
  href: string | null;
  readAt: string | null;
  createdAt: string;
};

export function NotificationsClient({
  roles,
  classes,
}: {
  roles: string[];
  classes: Array<{ id: string; name: string }>;
}) {
  const isAdmin = roles.includes('school_admin');
  const isTeacher = roles.includes('teacher');
  const canBroadcast = isAdmin || isTeacher;
  const [items, setItems] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState(isAdmin ? 'staff' : 'class');
  const [classGroupId, setClassGroupId] = useState(classes[0]?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [urgent, setUrgent] = useState(false);
  const [qhEnabled, setQhEnabled] = useState(true);
  const [qhStart, setQhStart] = useState('21:00');
  const [qhEnd, setQhEnd] = useState('06:00');
  const [qhZone, setQhZone] = useState('Africa/Lagos');
  const [qhSource, setQhSource] = useState<'account' | 'school'>('school');
  const [qhNow, setQhNow] = useState(false);
  const [deferredCount, setDeferredCount] = useState(0);
  const [qhLoaded, setQhLoaded] = useState(false);
  const [qhDirty, setQhDirty] = useState(false);

  async function refresh() {
    const res = await browserApi('/notifications', { method: 'GET', csrf: false });
    if (!res.ok) {
      setError('Unable to load notifications.');
      return;
    }
    const data = (await res.json()) as { notifications: Notification[]; unread: number };
    setItems(data.notifications ?? []);
    setUnread(data.unread ?? 0);
  }

  async function refreshQuietHours() {
    const res = await browserApi('/notifications/quiet-hours', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as {
      enabled: boolean;
      startsAt: string;
      endsAt: string;
      timeZone: string;
      source: 'account' | 'school';
      inQuietHoursNow: boolean;
      deferredCount: number;
    };
    setQhEnabled(data.enabled);
    setQhStart(data.startsAt.slice(0, 5));
    setQhEnd(data.endsAt.slice(0, 5));
    setQhZone(data.timeZone);
    setQhSource(data.source);
    setQhNow(data.inQuietHoursNow);
    setDeferredCount(data.deferredCount);
    setQhLoaded(true);
    setQhDirty(false);
  }

  useEffect(() => {
    void refresh();
    void refreshQuietHours();
  }, []);

  async function markAll() {
    const res = await browserApi('/notifications/read-all', { method: 'POST', body: '{}' });
    if (res.ok) await refresh();
  }

  async function markOne(id: string) {
    await browserApi(`/notifications/${id}/read`, { method: 'PATCH', body: '{}' });
    await refresh();
  }

  async function broadcast(e: FormEvent) {
    e.preventDefault();
    if (!canBroadcast) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const payload: Record<string, unknown> = {
        title,
        body,
        audience: isTeacher ? 'class' : audience,
      };
      if (isTeacher || audience === 'class') {
        payload.classGroupId = classGroupId;
      }
      if (isAdmin && urgent) payload.urgent = true;
      const res = await browserApi('/notifications/broadcast', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        recipientCount?: number;
        message?: string;
        code?: string;
        note?: string;
      };
      if (!res.ok) {
        setError(data.message || data.code || 'Broadcast failed.');
        return;
      }
      setMessage(
        `Sent to ${data.recipientCount ?? 0} in-app inbox(es). ${data.note ?? ''}`.trim(),
      );
      setTitle('');
      setBody('');
      setComposeOpen(false);
      setUrgent(false);
      await refresh();
      await refreshQuietHours();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-mod" data-hydrated="true">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}
      <PushOptIn />

      <DashBoard title="Quiet hours" subtitle="Your inbox wait window">
        {!qhLoaded ? (
          <p style={{ color: 'var(--ms-muted)' }}>Loading saved quiet hours…</p>
        ) : (
          <form
            className="ms-staff-form"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              setMessage(null);
              try {
                const res = await browserApi('/notifications/quiet-hours', {
                  method: 'PATCH',
                  body: JSON.stringify({ enabled: qhEnabled, startsAt: qhStart, endsAt: qhEnd }),
                });
                const data = (await res.json()) as { message?: string; code?: string };
                if (!res.ok) {
                  setError(data.message || data.code || 'Could not save quiet hours.');
                  return;
                }
                setMessage('Quiet hours saved. Unsaved times were not active.');
                await refreshQuietHours();
                await refresh();
              } finally {
                setBusy(false);
              }
            }}
          >
            <p style={{ color: 'var(--ms-muted)', marginTop: 0 }}>
              Time zone {qhZone}. Default school window is 21:00–06:00 overnight. Notices wait until the
              window ends; they are not thrown away. {qhSource === 'account' ? 'You have a personal override.' : 'You currently follow the school default.'}{' '}
              {qhNow ? 'Quiet hours are in effect now.' : 'Quiet hours are not in effect now.'}{' '}
              {deferredCount > 0 ? `${deferredCount} notice(s) waiting.` : null}{' '}
              {qhDirty ? 'These times are not saved yet.' : 'Showing the saved setting.'}
            </p>
            <label className="ms-field ms-medics-check">
              <input
                type="checkbox"
                checked={qhEnabled}
                onChange={(e) => {
                  setQhEnabled(e.target.checked);
                  setQhDirty(true);
                }}
              />
              <span>Hold interruptive notices during this window</span>
            </label>
            <TextField
              id="qh-start"
              label="Starts"
              type="time"
              value={qhStart}
              onChange={(ev) => {
                setQhStart(ev.target.value);
                setQhDirty(true);
              }}
            />
            <TextField
              id="qh-end"
              label="Ends"
              type="time"
              value={qhEnd}
              onChange={(ev) => {
                setQhEnd(ev.target.value);
                setQhDirty(true);
              }}
            />
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Save my quiet hours'}
            </Button>
          </form>
        )}
      </DashBoard>

      {canBroadcast && composeOpen ? (
        <div
          className="ms-gdn-modal-backdrop"
          role="presentation"
          onClick={() => !busy && setComposeOpen(false)}
        >
          <div
            className="ms-gdn-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="n-compose-title"
            onClick={(ev) => ev.stopPropagation()}
          >
            <h2 id="n-compose-title" style={{ marginTop: 0, color: 'var(--ms-navy)' }}>
              {isAdmin ? 'Send school notification' : 'Notify your class'}
            </h2>
            <p style={{ color: 'var(--ms-muted)', marginTop: 0 }}>
              In-app inbox only. Owner → teachers/parents; teacher → students in a taught class.
            </p>
          <form onSubmit={broadcast} className="ms-staff-form">
            <TextField
              id="n-title"
              label="Title"
              value={title}
              onChange={(ev) => setTitle(ev.target.value)}
              required
            />
            <TextField
              id="n-body"
              label="Message"
              value={body}
              onChange={(ev) => setBody(ev.target.value)}
              required
            />
            {isAdmin ? (
              <label className="ms-staff-select" htmlFor="n-audience">
                Audience
                <select
                  id="n-audience"
                  value={audience}
                  onChange={(ev) => setAudience(ev.target.value)}
                >
                  <option value="staff">Teachers / staff</option>
                  <option value="guardians">Parents / guardians</option>
                  <option value="students">Students</option>
                  <option value="school">Everyone with an account</option>
                  <option value="class">One class</option>
                </select>
              </label>
            ) : null}
            {isAdmin ? (
              <label className="ms-field ms-medics-check">
                <input
                  type="checkbox"
                  checked={urgent}
                  onChange={(e) => setUrgent(e.target.checked)}
                  disabled={busy}
                />
                <span>
                  Urgent — skip quiet hours
                  <small className="ms-led-meta">
                    Recorded against your name. Teachers cannot use this.
                  </small>
                </span>
              </label>
            ) : null}
            {(isTeacher || audience === 'class') && classes.length > 0 ? (
              <label className="ms-staff-select" htmlFor="n-class">
                Class
                <select
                  id="n-class"
                  value={classGroupId}
                  onChange={(ev) => setClassGroupId(ev.target.value)}
                  required
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <div className="ms-staff-actions">
              <Button type="submit" disabled={busy || !title.trim() || !body.trim()}>
                {busy ? 'Sending…' : 'Send in-app notification'}
              </Button>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => setComposeOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
          </div>
        </div>
      ) : null}

      <DashBoard title={`Inbox (${unread} unread)`} subtitle="Newest first">
        <div className="ms-staff-toolbar">
          <div />
          <div className="ms-staff-toolbar-right">
            {canBroadcast ? (
              <Button type="button" onClick={() => setComposeOpen(true)}>
                + Add New
              </Button>
            ) : null}
            <Button type="button" variant="secondary" onClick={() => void markAll()}>
              Mark all read
            </Button>
          </div>
        </div>
        <ul className="ms-mod-inbox">
          {items.map((n) => (
            <li key={n.id} className="ms-mod-inbox-item" data-read={n.readAt ? 'true' : 'false'}>
              <strong>{n.title}</strong>
              <p style={{ margin: '0.35rem 0' }}>{n.body}</p>
              <div className="ms-mod-inbox-meta">
                <span>{n.kind}</span>
                <time>{new Date(n.createdAt).toLocaleString()}</time>
                {!n.readAt ? (
                  <Button type="button" variant="secondary" onClick={() => void markOne(n.id)}>
                    Mark read
                  </Button>
                ) : null}
                {n.href ? <a href={n.href}>Open</a> : null}
              </div>
            </li>
          ))}
          {items.length === 0 ? (
            <li style={{ color: 'var(--ms-muted)' }}>No notifications yet.</li>
          ) : null}
        </ul>
      </DashBoard>
    </div>
  );
}
