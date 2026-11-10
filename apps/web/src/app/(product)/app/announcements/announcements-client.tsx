'use client';

import { FormEvent, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

type Announcement = {
  id: string;
  announcementNumber: string;
  title: string;
  body: string;
  status: string;
  audienceType: string;
  className: string | null;
  publishedAt?: string | null;
  urgent?: boolean;
  emailFamilies?: boolean;
  showOnWebsite?: boolean;
};

const BODY_MAX = 4000;

const AUDIENCE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'school', label: 'Everyone — parents, students and staff' },
  { value: 'staff', label: 'Staff only' },
  { value: 'students', label: 'Students only' },
  { value: 'guardians', label: 'Families — parents and guardians' },
  { value: 'class', label: 'A class' },
];

function audienceLabel(item: Announcement): string {
  if (item.audienceType === 'class' && item.className) return item.className;
  return AUDIENCE_OPTIONS.find((o) => o.value === item.audienceType)?.label ?? item.audienceType;
}

function sentWhen(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AnnouncementsClient({
  canManage,
  classes,
  initial,
}: {
  canManage: boolean;
  classes: Array<{ id: string; name: string }>;
  initial: Announcement[];
}) {
  const [items, setItems] = useState(initial);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audienceType, setAudienceType] = useState('school');
  const [classGroupId, setClassGroupId] = useState(classes[0]?.id ?? '');
  const [urgent, setUrgent] = useState(false);
  const [emailFamilies, setEmailFamilies] = useState(false);
  const [showOnWebsite, setShowOnWebsite] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const sent = useMemo(
    () => items.filter((item) => item.status === 'published'),
    [items],
  );

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    if (body.length > BODY_MAX) {
      setError(`Message is too long (${body.length}/${BODY_MAX}).`);
      return;
    }
    if (audienceType === 'class' && !classGroupId) {
      setError('Choose which class should see this.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const createRes = await browserApi('/announcements', {
        method: 'POST',
        body: JSON.stringify({
          title,
          body,
          audienceType,
          urgent,
          emailFamilies,
          showOnWebsite,
          ...(audienceType === 'class' ? { classGroupId } : {}),
        }),
      });
      const created = (await createRes.json()) as { announcement?: Announcement; code?: string };
      if (!createRes.ok || !created.announcement) {
        setError(created.code ?? 'Announcement was not created.');
        return;
      }
      const publishRes = await browserApi(`/announcements/${created.announcement.id}/publish`, {
        method: 'POST',
      });
      const published = (await publishRes.json()) as { announcement?: Announcement; code?: string };
      if (!publishRes.ok || !published.announcement) {
        setItems((prev) => [created.announcement!, ...prev]);
        setError(published.code ?? 'The notice was saved as a draft but was not sent.');
        return;
      }
      setItems((prev) => [published.announcement!, ...prev]);
      setTitle('');
      setBody('');
      setUrgent(false);
      setEmailFamilies(false);
      setShowOnWebsite(false);
      setAudienceType('school');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-ann" data-hydrated="true">
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}

      {canManage ? (
        <form className="ms-ann-card" onSubmit={(e) => void send(e)}>
          <h2>New announcement</h2>
          <label className="ms-field">
            <span className="ms-label">Title</span>
            <input
              className="ms-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={160}
              required
              disabled={busy}
              placeholder="Gate closed tomorrow"
            />
          </label>
          <label className="ms-field">
            <span className="ms-label">Message</span>
            <textarea
              className="ms-input ms-ann-body"
              value={body}
              onChange={(e) => setBody(e.target.value.slice(0, BODY_MAX))}
              required
              disabled={busy}
              rows={6}
              maxLength={BODY_MAX}
              placeholder="Write it as you would say it to a parent at the gate."
            />
            <em className="ms-ann-count">
              {body.length}/{BODY_MAX}
            </em>
          </label>
          <label className="ms-field">
            <span className="ms-label">Who sees it</span>
            <select
              className="ms-input"
              value={audienceType}
              onChange={(e) => setAudienceType(e.target.value)}
              disabled={busy}
            >
              {AUDIENCE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          {audienceType === 'class' ? (
            <label className="ms-field">
              <span className="ms-label">Class</span>
              <select
                className="ms-input"
                value={classGroupId}
                onChange={(e) => setClassGroupId(e.target.value)}
                required
                disabled={busy}
              >
                {classes.map((klass) => (
                  <option key={klass.id} value={klass.id}>
                    {klass.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="ms-field ms-medics-check">
            <input
              type="checkbox"
              checked={urgent}
              onChange={(e) => setUrgent(e.target.checked)}
              disabled={busy}
            />
            <span>
              Urgent
              <small className="ms-led-meta">
                Goes out straight away. Quiet hours (school policy, default 21:00–06:00 Africa/Lagos)
                are bypassed for this announcement and the bypass is recorded against your name.
                Ordinary notices wait until quiet hours end — they are not deleted.
              </small>
            </span>
          </label>
          <label className="ms-field ms-medics-check">
            <input
              type="checkbox"
              checked={emailFamilies}
              onChange={(e) => setEmailFamilies(e.target.checked)}
              disabled={busy}
            />
            <span>
              Also email families
              <small className="ms-led-meta">
                The whole announcement goes to every parent with an email address. An email cannot
                be withdrawn. Parents can unsubscribe from announcement emails.
              </small>
            </span>
          </label>
          <label className="ms-field ms-medics-check">
            <input
              type="checkbox"
              checked={showOnWebsite}
              onChange={(e) => setShowOnWebsite(e.target.checked)}
              disabled={busy}
            />
            <span>
              Show on the school website
              <small className="ms-led-meta">Anyone on the internet can read this. Never a pupil.</small>
            </span>
          </label>

          <button type="submit" className="ms-ann-send" disabled={busy}>
            {busy ? 'Sending…' : 'Send announcement'}
          </button>
        </form>
      ) : null}

      <section className="ms-ann-sent">
        <h2>Sent</h2>
        {sent.length === 0 ? (
          <p className="ms-ann-empty">Nothing has been announced yet.</p>
        ) : (
          <ul>
            {sent.map((item) => (
              <li key={item.id}>
                <Link href={`/app/announcements/${item.id}`}>
                  <strong>
                    {item.title}
                    {item.urgent ? <em className="ms-ann-urgent">Urgent</em> : null}
                  </strong>
                  <span>
                    {sentWhen(item.publishedAt)}
                    {sentWhen(item.publishedAt) ? ' · ' : ''}
                    {audienceLabel(item)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
