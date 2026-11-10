'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { RichTextEditor } from '../../rich-text-editor';

type Template = {
  id: string;
  slug: string;
  systemKey: string | null;
  name: string;
  description: string;
  subject: string;
  preheader: string;
  heading: string;
  bodyHtml: string;
  ctaLabel: string;
  ctaUrl: string;
  footerHtml: string;
  isSystem: boolean;
};

type Preview = { subject: string; text: string; html: string };

export function TemplateEditor({ templateId }: { templateId: string }) {
  const [tpl, setTpl] = useState<Template | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [subject, setSubject] = useState('');
  const [preheader, setPreheader] = useState('');
  const [heading, setHeading] = useState('');
  const [bodyHtml, setBodyHtml] = useState('');
  const [ctaLabel, setCtaLabel] = useState('');
  const [ctaUrl, setCtaUrl] = useState('');
  const [footerHtml, setFooterHtml] = useState('');

  useEffect(() => {
    void (async () => {
      try {
        const res = await browserApi(`/platform/email-templates/${templateId}`, {
          method: 'GET',
          csrf: false,
        });
        if (!res.ok) {
          setError('Unable to load template.');
          return;
        }
        const data = (await res.json()) as Template;
        setTpl(data);
        setName(data.name);
        setDescription(data.description);
        setSubject(data.subject);
        setPreheader(data.preheader);
        setHeading(data.heading);
        setBodyHtml(data.bodyHtml);
        setCtaLabel(data.ctaLabel);
        setCtaUrl(data.ctaUrl);
        setFooterHtml(data.footerHtml);
      } catch {
        setError('Unable to load template.');
      }
    })();
  }, [templateId]);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatus('');
    try {
      const res = await browserApi(`/platform/email-templates/${templateId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          description,
          subject,
          preheader,
          heading,
          bodyHtml,
          ctaLabel,
          ctaUrl,
          footerHtml,
        }),
      });
      if (!res.ok) {
        setError('Save failed.');
        return;
      }
      setStatus('Saved.');
      const data = (await res.json()) as Template;
      setTpl(data);
    } catch {
      setError('Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function onPreview() {
    setBusy(true);
    setError(null);
    try {
      // Save first so preview matches editor if they want live — use current fields via save then preview
      await browserApi(`/platform/email-templates/${templateId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          description,
          subject,
          preheader,
          heading,
          bodyHtml,
          ctaLabel,
          ctaUrl,
          footerHtml,
        }),
      });
      const res = await browserApi(`/platform/email-templates/${templateId}/preview`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        setError('Preview failed.');
        return;
      }
      setPreview((await res.json()) as Preview);
      setStatus('Preview updated (sample merge fields).');
    } catch {
      setError('Preview failed.');
    } finally {
      setBusy(false);
    }
  }

  async function onTestSend() {
    setBusy(true);
    setError(null);
    setStatus('');
    try {
      await browserApi(`/platform/email-templates/${templateId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          description,
          subject,
          preheader,
          heading,
          bodyHtml,
          ctaLabel,
          ctaUrl,
          footerHtml,
        }),
      });
      const res = await browserApi(`/platform/email-templates/${templateId}/test-send`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        setError('Test send failed.');
        return;
      }
      const data = (await res.json()) as { to?: string; result?: { status?: string } };
      setStatus(`Test send ${data.result?.status ?? 'done'} to ${data.to ?? 'your account'}.`);
    } catch {
      setError('Test send failed.');
    } finally {
      setBusy(false);
    }
  }

  if (error && !tpl) return <Alert tone="error">{error}</Alert>;
  if (!tpl) return <p className="ms-ov-quiet">Loading editor…</p>;

  return (
    <div className="ms-em-editor">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {status ? <Alert>{status}</Alert> : null}
      <p className="ms-desk-note">
        Merge fields: {'{{schoolName}}'}, {'{{ownerName}}'}, {'{{activateUrl}}'}, {'{{setupUrl}}'},{' '}
        {'{{homeUrl}}'}, {'{{incompleteStages}}'}, {'{{trialEndsOn}}'}, {'{{supportUrl}}'}. Brand
        shell is applied on send. Trial ending has no scheduler until OD-18.
      </p>
      <form className="ms-em-editor-form" onSubmit={onSave}>
        <div className="ms-field">
          <label className="ms-label" htmlFor="ed-name">
            Name
          </label>
          <input
            id="ed-name"
            className="ms-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            disabled={busy}
          />
        </div>
        <div className="ms-field">
          <label className="ms-label" htmlFor="ed-desc">
            Description
          </label>
          <input
            id="ed-desc"
            className="ms-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={busy}
          />
        </div>
        <div className="ms-field">
          <label className="ms-label" htmlFor="ed-subject">
            Subject
          </label>
          <input
            id="ed-subject"
            className="ms-input"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            required
            disabled={busy}
          />
        </div>
        <div className="ms-field">
          <label className="ms-label" htmlFor="ed-pre">
            Preheader
          </label>
          <input
            id="ed-pre"
            className="ms-input"
            value={preheader}
            onChange={(e) => setPreheader(e.target.value)}
            disabled={busy}
          />
        </div>
        <div className="ms-field">
          <label className="ms-label" htmlFor="ed-heading">
            Heading
          </label>
          <input
            id="ed-heading"
            className="ms-input"
            value={heading}
            onChange={(e) => setHeading(e.target.value)}
            disabled={busy}
          />
        </div>
        <RichTextEditor
          id="ed-body"
          label="Body"
          value={bodyHtml}
          onChange={setBodyHtml}
          disabled={busy}
        />
        <div className="ms-field">
          <label className="ms-label" htmlFor="ed-cta-label">
            CTA label
          </label>
          <input
            id="ed-cta-label"
            className="ms-input"
            value={ctaLabel}
            onChange={(e) => setCtaLabel(e.target.value)}
            disabled={busy}
          />
        </div>
        <div className="ms-field">
          <label className="ms-label" htmlFor="ed-cta-url">
            CTA URL
          </label>
          <input
            id="ed-cta-url"
            className="ms-input"
            value={ctaUrl}
            onChange={(e) => setCtaUrl(e.target.value)}
            disabled={busy}
            placeholder="{{activateUrl}}"
          />
        </div>
        <RichTextEditor
          id="ed-footer"
          label="Footer"
          value={footerHtml}
          onChange={setFooterHtml}
          disabled={busy}
        />
        <div className="ms-em-editor-actions">
          <Button type="submit" disabled={busy}>
            {busy ? 'Working…' : 'Save'}
          </Button>
          <Button type="button" disabled={busy} onClick={() => void onPreview()}>
            Preview
          </Button>
          <Button type="button" disabled={busy} onClick={() => void onTestSend()}>
            Test send to me
          </Button>
          <a className="ms-cc-page-btn" href="/platform/email?tab=templates">
            Back to templates
          </a>
        </div>
      </form>
      {preview ? (
        <div className="ms-em-preview">
          <h2>Preview</h2>
          <p>
            <strong>Subject:</strong> {preview.subject}
          </p>
          <iframe
            title="Email preview"
            className="ms-em-preview-frame"
            srcDoc={preview.html}
            sandbox=""
          />
        </div>
      ) : null}
    </div>
  );
}
