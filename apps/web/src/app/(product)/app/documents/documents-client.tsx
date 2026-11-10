'use client';

import { FormEvent, useState } from 'react';
import { Alert, Button, TextField } from '@myskolos/ui';
import { browserApi, browserCsrfToken } from '@/lib/browser-api';

type Template = {
  id: string;
  kind: string;
  name: string;
  headerText: string;
  bodyText: string;
  footerText: string;
  isActive: boolean;
};

type Doc = {
  id: string;
  documentNumber: string;
  title: string;
  originalFilename: string;
  category: string;
  lifecycle: string;
  scanStatus: string;
  scanEngine: string | null;
  scanDetail: string | null;
  downloadable: boolean;
  byteSize: number;
};

function scanLabel(d: Doc): string {
  if (d.scanEngine) return `${d.scanStatus} (${d.scanEngine})`;
  return d.scanStatus;
}

export function DocumentsClient({
  initial,
  initialTemplates,
}: {
  initial: Doc[];
  initialTemplates: Template[];
}) {
  const [items, setItems] = useState(initial);
  const [templates, setTemplates] = useState(initialTemplates);
  const [tmplKind, setTmplKind] = useState('letterhead');
  const [tmplName, setTmplName] = useState('');
  const [tmplHeader, setTmplHeader] = useState('');
  const [tmplBody, setTmplBody] = useState('');
  const [tmplFooter, setTmplFooter] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('general');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const res = await browserApi('/documents', { method: 'GET', csrf: false });
    if (!res.ok) return;
    const data = (await res.json()) as { documents: Doc[] };
    setItems(data.documents);
  }

  async function upload(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setError('Choose a PDF, JPEG or PNG file.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const token = await browserCsrfToken();
      const body = new FormData();
      body.set('title', title.trim() || file.name);
      body.set('category', category);
      body.set('ownerType', 'school');
      body.set('file', file);
      const res = await fetch('/api/v1/documents', {
        method: 'POST',
        credentials: 'include',
        headers: { 'x-csrf-token': token },
        body,
      });
      const data = (await res.json()) as { document?: Doc; code?: string; message?: string };
      if (!res.ok || !data.document) {
        setError(data.message ?? data.code ?? 'Upload rejected');
        return;
      }
      const d = data.document;
      if (d.downloadable) {
        setMessage(`${d.documentNumber} accepted and ready to download.`);
      } else if (d.scanStatus === 'unavailable') {
        setMessage(
          `${d.documentNumber} is quarantined — malware scanner unavailable (fail closed).`,
        );
      } else {
        setMessage(
          `${d.documentNumber} stays quarantined until scan status is clean. Lifecycle: ${d.lifecycle}.`,
        );
      }
      setItems((prev) => [d, ...prev]);
      setFile(null);
      setTitle('');
    } finally {
      setBusy(false);
    }
  }

  async function archive(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/documents/${id}/archive`, { method: 'POST', body: '{}' });
      if (!res.ok) {
        setError('Archive failed');
        return;
      }
      await refresh();
      setMessage('Document archived.');
    } finally {
      setBusy(false);
    }
  }

  async function saveTemplate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await browserApi('/documents/templates', {
        method: 'POST',
        csrf: true,
        body: JSON.stringify({
          kind: tmplKind,
          name: tmplName.trim(),
          headerText: tmplHeader,
          bodyText: tmplBody,
          footerText: tmplFooter,
          isActive: true,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        setError(data.message ?? 'Template was not saved.');
        return;
      }
      const listed = await browserApi('/documents/templates', { method: 'GET', csrf: false });
      if (listed.ok) {
        const data = (await listed.json()) as { templates: Template[] };
        setTemplates(data.templates);
      }
      setMessage('Template saved. Active templates of this kind replace the previous one.');
      setTmplName('');
      setTmplHeader('');
      setTmplBody('');
      setTmplFooter('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-docs" data-hydrated="true">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}

      <div className="ms-docs-grid">
        <section className="ms-docs-panel" aria-labelledby="docs-upload-heading">
          <h2 id="docs-upload-heading">Add to the vault</h2>
          <p>
            PDF, JPEG or PNG only. Files stay quarantined until content checks and malware scanning
            accept them. Download is denied while a scan is pending, failed, or unavailable.
          </p>
          <form onSubmit={upload} className="ms-docs-form" aria-label="Upload document">
            <TextField
              id="doc-title"
              label="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. School policy 2026"
            />
            <label className="ms-docs-label" htmlFor="doc-category">
              Category
              <select id="doc-category" className="ms-input" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="general">General</option>
                <option value="student">Student</option>
                <option value="staff">Staff</option>
                <option value="admission">Admission</option>
              </select>
            </label>
            <label className="ms-docs-drop" htmlFor="doc-file">
              <input
                id="doc-file"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <strong>{file ? file.name : 'Choose a file'}</strong>
              <span>PDF, JPEG or PNG — scanned before anyone can download it</span>
            </label>
            <Button type="submit" disabled={busy}>
              {busy ? 'Uploading…' : 'Upload to vault'}
            </Button>
          </form>
        </section>

        <section className="ms-docs-panel" aria-labelledby="docs-dir-heading">
          <h2 id="docs-dir-heading">School vault</h2>
          <p>Accepted files become downloadable. Archived records stay listed but cannot be downloaded.</p>
          {items.length === 0 ? (
            <p className="ms-docs-empty">Nothing in the vault yet.</p>
          ) : (
            <ul className="ms-docs-list">
              {items.map((d) => (
                <li key={d.id} className="ms-docs-item">
                  <div>
                    <strong>
                      {d.title} <em>{d.documentNumber}</em>
                    </strong>
                    <span>
                      {d.originalFilename} · {d.category} · scan {scanLabel(d)}
                    </span>
                  </div>
                  <div className="ms-docs-item-actions">
                    <em className={`ms-docs-life ms-docs-life--${d.lifecycle}`}>{d.lifecycle}</em>
                    {d.downloadable ? (
                      <a className="ms-docs-dl" href={`/api/v1/documents/${d.id}/download`}>
                        Download
                      </a>
                    ) : (
                      <span className="ms-docs-blocked">Download blocked</span>
                    )}
                    {d.lifecycle !== 'archived' ? (
                      <button type="button" className="ms-docs-arch" disabled={busy} onClick={() => void archive(d.id)}>
                        Archive
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="ms-docs-panel" aria-labelledby="docs-tmpl-heading" style={{ marginTop: '1.5rem' }}>
        <h2 id="docs-tmpl-heading">Print templates</h2>
        <p>
          School-local letterhead, report-card and transcript wording. Not a public website CMS.
          Report PDFs and transcripts pick up the active template of each kind.
        </p>
        <form onSubmit={saveTemplate} className="ms-docs-form" aria-label="Save print template">
          <label className="ms-docs-label" htmlFor="tmpl-kind">
            Kind
            <select
              id="tmpl-kind"
              className="ms-input"
              value={tmplKind}
              onChange={(e) => setTmplKind(e.target.value)}
            >
              <option value="letterhead">Letterhead</option>
              <option value="report_card">Report card</option>
              <option value="transcript">Transcript</option>
            </select>
          </label>
          <TextField
            id="tmpl-name"
            label="Template name"
            value={tmplName}
            onChange={(e) => setTmplName(e.target.value)}
            required
          />
          <TextField
            id="tmpl-header"
            label="Header"
            value={tmplHeader}
            onChange={(e) => setTmplHeader(e.target.value)}
          />
          <TextField
            id="tmpl-body"
            label="Body"
            value={tmplBody}
            onChange={(e) => setTmplBody(e.target.value)}
          />
          <TextField
            id="tmpl-footer"
            label="Footer"
            value={tmplFooter}
            onChange={(e) => setTmplFooter(e.target.value)}
          />
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save active template'}
          </Button>
        </form>
        {templates.length === 0 ? (
          <p className="ms-docs-empty">No print templates yet.</p>
        ) : (
          <ul className="ms-docs-list">
            {templates.map((t) => (
              <li key={t.id} className="ms-docs-item">
                <div>
                  <strong>
                    {t.name} <em>{t.kind}</em>
                  </strong>
                  <span>{t.isActive ? 'Active' : 'Inactive'}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
