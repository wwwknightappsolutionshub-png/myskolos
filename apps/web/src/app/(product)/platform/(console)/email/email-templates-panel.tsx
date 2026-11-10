'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

export type EmailTemplateSummary = {
  id: string;
  slug: string;
  systemKey: string | null;
  name: string;
  description: string;
  isSystem: boolean;
  updatedAt: string;
};

export function EmailTemplatesPanel() {
  const [templates, setTemplates] = useState<EmailTemplateSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');

  async function load() {
    setError(null);
    try {
      const res = await browserApi('/platform/email-templates', { method: 'GET', csrf: false });
      if (!res.ok) {
        setError('Unable to load email templates.');
        return;
      }
      const data = (await res.json()) as { templates: EmailTemplateSummary[] };
      setTemplates(data.templates ?? []);
    } catch {
      setError('Unable to load email templates.');
    } finally {
      setLoaded(true);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatus('');
    try {
      const res = await browserApi('/platform/email-templates', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          subject: subject.trim(),
          heading: name.trim(),
          bodyHtml: '<p>Write your message here.</p>',
          footerHtml: '<p>MySkolOS</p>',
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
        setError(body.message ?? body.code ?? 'Create failed');
        return;
      }
      const created = (await res.json()) as EmailTemplateSummary;
      setStatus('Template created.');
      setShowCreate(false);
      setName('');
      setSubject('');
      window.location.href = `/platform/email/templates/${created.id}`;
    } catch {
      setError('Create failed.');
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(id: string) {
    if (!window.confirm('Delete this custom template?')) return;
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/platform/email-templates/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        setError('Delete failed (system templates cannot be removed).');
        return;
      }
      setStatus('Template deleted.');
      await load();
    } catch {
      setError('Delete failed.');
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) return <p className="ms-ov-quiet">Loading templates…</p>;

  return (
    <div className="ms-em-templates">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {status ? <Alert>{status}</Alert> : null}
      <div className="ms-em-templates-head">
        <p className="ms-desk-note">
          System templates power registration, incomplete setup, trial ending (preview only — OD-18),
          and successful onboard. Custom templates are editable here; wire them to events in a later
          pass. Outbox is not delivery proof.
        </p>
        <Button type="button" disabled={busy} onClick={() => setShowCreate((v) => !v)}>
          {showCreate ? 'Cancel' : 'Create template'}
        </Button>
      </div>

      {showCreate ? (
        <form className="ms-em-create" onSubmit={onCreate}>
          <div className="ms-field">
            <label className="ms-label" htmlFor="tpl-name">
              Name
            </label>
            <input
              id="tpl-name"
              className="ms-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={200}
            />
          </div>
          <div className="ms-field">
            <label className="ms-label" htmlFor="tpl-subject">
              Subject
            </label>
            <input
              id="tpl-subject"
              className="ms-input"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              required
              maxLength={300}
              placeholder="e.g. Welcome to {{schoolName}}"
            />
          </div>
          <Button type="submit" disabled={busy}>
            {busy ? 'Creating…' : 'Create and edit'}
          </Button>
        </form>
      ) : null}

      <ul className="ms-em-tpl-list">
        {templates.map((t) => (
          <li key={t.id} className="ms-em-tpl-item">
            <div>
              <strong>{t.name}</strong>
              <span className="ms-em-tpl-meta">
                {t.isSystem ? 'System' : 'Custom'}
                {t.systemKey ? ` · ${t.systemKey}` : ''}
              </span>
              <p>{t.description || 'No description.'}</p>
            </div>
            <div className="ms-em-tpl-actions">
              <a className="ms-cc-page-btn ms-cc-page-btn--primary" href={`/platform/email/templates/${t.id}`}>
                Edit
              </a>
              {!t.isSystem ? (
                <button
                  type="button"
                  className="ms-cc-page-btn"
                  disabled={busy}
                  onClick={() => void onDelete(t.id)}
                >
                  Delete
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
