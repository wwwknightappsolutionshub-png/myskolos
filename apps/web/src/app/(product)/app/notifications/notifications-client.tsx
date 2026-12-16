'use client';

import { FormEvent, useEffect, useId, useState } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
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
  const uid = useId();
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
    <div className="ms-notif-workspace" data-hydrated="true">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}

      <div className="ms-notif-kpis" aria-label="Notification summary">
        <div className="ms-notif-kpi">
          <strong>{unread}</strong>
          <span>Unread</span>
        </div>
        <div className="ms-notif-kpi">
          <strong>{items.length}</strong>
          <span>In inbox</span>
        </div>
        <div className="ms-notif-kpi">
          <strong>{deferredCount}</strong>
          <span>Waiting (quiet hours)</span>
        </div>
        <div className={`ms-notif-kpi${qhNow ? ' ms-notif-kpi--live' : ''}`}>
          <strong>{qhNow ? 'On' : 'Off'}</strong>
          <span>Quiet hours now</span>
        </div>
      </div>

      <div className="ms-notif-prefs">
        <PushOptIn />

        <section className="ms-notif-panel" aria-labelledby={`${uid}-qh`}>
          <header className="ms-notif-panel-head">
            <p className="ms-notif-kicker">Delivery window</p>
            <h2 id={`${uid}-qh`}>Quiet hours</h2>
          </header>
          <p className="ms-notif-lede">
            During quiet hours, interruptive notices wait until the window ends — they are not deleted.
          </p>
          {!qhLoaded ? (
            <p className="ms-notif-empty">Loading saved quiet hours…</p>
          ) : (
            <form
              className="ms-notif-qh-form"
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
                  setMessage('Quiet hours saved.');
                  await refreshQuietHours();
                  await refresh();
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label className="ms-notif-check">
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
              <div className="ms-notif-status">
                <span className={`ms-notif-pill${qhNow ? ' ms-notif-pill--on' : ''}`}>
                  {qhNow ? 'Quiet hours active' : 'Outside quiet hours'}
                </span>
                <span className={`ms-notif-pill${qhSource === 'account' ? ' ms-notif-pill--on' : ''}`}>
                  {qhSource === 'account' ? 'Personal override' : 'School default'}
                </span>
                {qhDirty ? <span className="ms-notif-pill ms-notif-pill--warn">Unsaved changes</span> : null}
              </div>
              <p className="ms-notif-qh-meta">
                Time zone <strong>{qhZone}</strong>. Typical overnight window{' '}
                <strong>21:00–06:00</strong>.
                {deferredCount > 0 ? ` ${deferredCount} notice(s) waiting to deliver.` : null}
              </p>
              <div className="ms-notif-time-grid">
                <TextField
                  id={`${uid}-qh-start`}
                  label="Starts"
                  type="time"
                  value={qhStart}
                  onChange={(ev) => {
                    setQhStart(ev.target.value);
                    setQhDirty(true);
                  }}
                />
                <TextField
                  id={`${uid}-qh-end`}
                  label="Ends"
                  type="time"
                  value={qhEnd}
                  onChange={(ev) => {
                    setQhEnd(ev.target.value);
                    setQhDirty(true);
                  }}
                />
              </div>
              <div className="ms-notif-actions">
                <Button type="submit" disabled={busy}>
                  {busy ? 'Saving…' : 'Save quiet hours'}
                </Button>
              </div>
            </form>
          )}
        </section>
      </div>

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
                <SelectMenu id="n-audience" value={audience} onChange={setAudience} options={[{ value: "staff", label: "Teachers / staff" }, { value: "guardians", label: "Parents / guardians" }, { value: "students", label: "Students" }, { value: "school", label: "Everyone with an account" }, { value: "class", label: "One class" }]} />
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
                <SelectMenu id="n-class" value={classGroupId} onChange={setClassGroupId} required options={[...classes.map((c) => ({ value: String(c.id), label: c.name }))]} />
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

      <section className="ms-notif-panel" aria-labelledby={`${uid}-inbox`}>
        <div className="ms-notif-inbox-head">
          <header className="ms-notif-panel-head ms-notif-inbox-title">
            <div>
              <p className="ms-notif-kicker">Inbox</p>
              <h2 id={`${uid}-inbox`}>
                {unread} unread · notifications
              </h2>
            </div>
          </header>
          <div className="ms-notif-inbox-actions">
            {canBroadcast ? (
              <Button type="button" onClick={() => setComposeOpen(true)}>
                + Add new
              </Button>
            ) : null}
            <Button type="button" variant="secondary" onClick={() => void markAll()}>
              Mark all read
            </Button>
          </div>
        </div>
        <p className="ms-notif-lede">Newest first. School and platform broadcasts appear here.</p>
        {items.length === 0 ? (
          <p className="ms-notif-empty">No notifications yet.</p>
        ) : (
          <ul className="ms-notif-inbox-list">
            {items.map((n) => (
              <li key={n.id} className="ms-notif-inbox-item" data-read={n.readAt ? 'true' : 'false'}>
                <strong>{n.title}</strong>
                <p>{n.body}</p>
                <div className="ms-notif-inbox-meta">
                  <span>{n.kind}</span>
                  <time dateTime={n.createdAt}>{new Date(n.createdAt).toLocaleString()}</time>
                  {!n.readAt ? (
                    <Button type="button" variant="secondary" onClick={() => void markOne(n.id)}>
                      Mark read
                    </Button>
                  ) : null}
                  {n.href ? <a href={n.href}>Open</a> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
