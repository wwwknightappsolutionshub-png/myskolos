'use client';

import { FormEvent, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, SelectMenu } from '@myskolos/ui';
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
  const uid = useId();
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
  const drafts = useMemo(
    () => items.filter((item) => item.status !== 'published').length,
    [items],
  );
  const urgentSent = useMemo(() => sent.filter((item) => item.urgent).length, [sent]);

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
    <div className="ms-ann-workspace" data-hydrated="true">
      {error ? (
        <Alert tone="error" role="alert">
          {error}
        </Alert>
      ) : null}

      <div className="ms-ann-kpis" aria-label="Announcement summary">
        <div className="ms-ann-kpi">
          <strong>{sent.length}</strong>
          <span>Sent</span>
        </div>
        <div className="ms-ann-kpi">
          <strong>{urgentSent}</strong>
          <span>Urgent sent</span>
        </div>
        <div className="ms-ann-kpi">
          <strong>{drafts}</strong>
          <span>Not published</span>
        </div>
      </div>

      <div className={`ms-ann-layout${canManage ? '' : ' is-readonly'}`}>
        {canManage ? (
          <section className="ms-ann-panel" aria-labelledby={`${uid}-compose`}>
            <header className="ms-ann-panel-head">
              <p className="ms-ann-kicker">Compose</p>
              <h2 id={`${uid}-compose`}>New announcement</h2>
            </header>
            <p className="ms-ann-lede">
              Published notices appear in the portal for the audience you pick. Sending also records your name
              against delivery options.
            </p>

            <form className="ms-ann-compose-form" onSubmit={(e) => void send(e)}>
              <div className="ms-ann-compose-grid">
                <label className="ms-field" htmlFor={`${uid}-title`}>
                  <span className="ms-label">Title</span>
                  <input
                    id={`${uid}-title`}
                    className="ms-input"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={160}
                    required
                    disabled={busy}
                    placeholder="Gate closed tomorrow"
                  />
                </label>
                <label className="ms-field" htmlFor={`${uid}-body`}>
                  <span className="ms-label">Message</span>
                  <textarea
                    id={`${uid}-body`}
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
              </div>

              <div className="ms-ann-compose-audience">
                <label className="ms-field" htmlFor={`${uid}-audience`}>
                  <span className="ms-label">Who sees it</span>
                  <SelectMenu
                    id={`${uid}-audience`}
                    className="ms-input"
                    value={audienceType}
                    onChange={setAudienceType}
                    disabled={busy}
                    options={AUDIENCE_OPTIONS.map((opt) => ({
                      value: String(opt.value),
                      label: opt.label,
                    }))}
                  />
                </label>
                {audienceType === 'class' ? (
                  <label className="ms-field" htmlFor={`${uid}-class`}>
                    <span className="ms-label">Class</span>
                    <SelectMenu
                      id={`${uid}-class`}
                      className="ms-input"
                      value={classGroupId}
                      onChange={setClassGroupId}
                      required
                      disabled={busy}
                      options={classes.map((klass) => ({
                        value: String(klass.id),
                        label: klass.name,
                      }))}
                    />
                  </label>
                ) : null}
              </div>

              <fieldset className="ms-ann-options">
                <legend>Delivery options</legend>
                <label className="ms-ann-option">
                  <input
                    type="checkbox"
                    checked={urgent}
                    onChange={(e) => setUrgent(e.target.checked)}
                    disabled={busy}
                  />
                  <span>
                    <strong>Urgent</strong>
                    <small>
                      Sends immediately and bypasses quiet hours (school policy, default 21:00–06:00 Africa/Lagos).
                      The bypass is recorded against your name.
                    </small>
                  </span>
                </label>
                <label className="ms-ann-option">
                  <input
                    type="checkbox"
                    checked={emailFamilies}
                    onChange={(e) => setEmailFamilies(e.target.checked)}
                    disabled={busy}
                  />
                  <span>
                    <strong>Also email families</strong>
                    <small>
                      Emails every parent with an address. Email cannot be withdrawn; parents may unsubscribe from
                      announcement emails.
                    </small>
                  </span>
                </label>
                <label className="ms-ann-option">
                  <input
                    type="checkbox"
                    checked={showOnWebsite}
                    onChange={(e) => setShowOnWebsite(e.target.checked)}
                    disabled={busy}
                  />
                  <span>
                    <strong>Show on the school website</strong>
                    <small>Public on the internet. Never shown to pupils as a website visitor flow.</small>
                  </span>
                </label>
              </fieldset>

              <div className="ms-ann-actions">
                <button type="submit" className="ms-ann-send" disabled={busy}>
                  {busy ? 'Sending…' : 'Send announcement'}
                </button>
              </div>
            </form>
          </section>
        ) : null}

        <section className="ms-ann-panel" aria-labelledby={`${uid}-sent`}>
          <header className="ms-ann-panel-head">
            <p className="ms-ann-kicker">History</p>
            <h2 id={`${uid}-sent`}>Sent announcements</h2>
          </header>
          <p className="ms-ann-lede">
            Open a notice for full text, audience and delivery record. Families see published items in the portal.
          </p>
          {sent.length === 0 ? (
            <p className="ms-ann-empty">Nothing has been announced yet.</p>
          ) : (
            <ul className="ms-ann-history-list">
              {sent.map((item) => (
                <li key={item.id}>
                  <Link href={`/app/announcements/${item.id}`}>
                    <span className="ms-ann-history-title">
                      {item.title}
                      <span className="ms-ann-tags">
                        {item.urgent ? <em className="ms-ann-tag ms-ann-tag--urgent">Urgent</em> : null}
                        {item.emailFamilies ? <em className="ms-ann-tag ms-ann-tag--email">Email</em> : null}
                        {item.showOnWebsite ? <em className="ms-ann-tag ms-ann-tag--web">Website</em> : null}
                      </span>
                    </span>
                    <span className="ms-ann-history-meta">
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
    </div>
  );
}