'use client';

import { FormEvent, useId, useMemo, useState } from 'react';
import { Alert, Button, TextField, SelectMenu } from '@myskolos/ui';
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
  const uid = useId();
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

  const downloadable = useMemo(() => items.filter((d) => d.downloadable).length, [items]);
  const quarantined = useMemo(() => items.filter((d) => !d.downloadable).length, [items]);
  const activeTemplates = useMemo(() => templates.filter((t) => t.isActive).length, [templates]);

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
    <div className="ms-docs-workspace" data-hydrated="true">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}

      <div className="ms-docs-kpis" aria-label="Documents summary">
        <div className="ms-docs-kpi">
          <strong>{items.length}</strong>
          <span>In vault</span>
        </div>
        <div className="ms-docs-kpi">
          <strong>{downloadable}</strong>
          <span>Downloadable</span>
        </div>
        <div className="ms-docs-kpi">
          <strong>{quarantined}</strong>
          <span>Blocked / scanning</span>
        </div>
        <div className="ms-docs-kpi">
          <strong>{activeTemplates}</strong>
          <span>Active templates</span>
        </div>
      </div>

      <section className="ms-docs-zone" aria-labelledby={`${uid}-vault-zone`}>
        <div className="ms-docs-zone-banner">
          <span className="ms-docs-step" aria-hidden="true">
            1
          </span>
          <div>
            <h2 id={`${uid}-vault-zone`}>School vault</h2>
            <p>
              Upload PDF, JPEG or PNG. Files stay quarantined until scanning accepts them; download stays
              blocked while a scan is pending, failed, or unavailable.
            </p>
          </div>
        </div>

        <div className="ms-docs-split">
          <article className="ms-docs-subcard ms-docs-subcard--vault" aria-labelledby={`${uid}-upload`}>
            <header className="ms-docs-subcard-head">
              <h3 id={`${uid}-upload`}>Add to the vault</h3>
            </header>
            <p className="ms-docs-subcard-note">
              Choose a file, then upload. Title defaults to the file name if you leave it blank.
            </p>
            <form onSubmit={upload} className="ms-docs-form">
              <TextField
                id={`${uid}-doc-title`}
                label="Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. School policy 2026"
                disabled={busy}
              />
              <label className="ms-docs-label" htmlFor={`${uid}-doc-category`}>
                Category
                <SelectMenu
                  id={`${uid}-doc-category`}
                  className="ms-input"
                  value={category}
                  onChange={setCategory}
                  disabled={busy}
                  options={[
                    { value: 'general', label: 'General' },
                    { value: 'student', label: 'Student' },
                    { value: 'staff', label: 'Staff' },
                    { value: 'admission', label: 'Admission' },
                  ]}
                />
              </label>
              <label className="ms-docs-drop" htmlFor={`${uid}-doc-file`}>
                <input
                  id={`${uid}-doc-file`}
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  disabled={busy}
                />
                <strong>{file ? file.name : 'Choose a file'}</strong>
                <span>Scanned before anyone can download</span>
              </label>
              <div className="ms-docs-actions">
                <Button type="submit" disabled={busy}>
                  {busy ? 'Uploading…' : 'Upload to vault'}
                </Button>
              </div>
            </form>
          </article>

          <article className="ms-docs-subcard" aria-labelledby={`${uid}-vault-list`}>
            <header className="ms-docs-subcard-head">
              <h3 id={`${uid}-vault-list`}>Files in the vault</h3>
            </header>
            <p className="ms-docs-subcard-note">
              Accepted files are downloadable. Archived records stay listed but cannot be downloaded.
            </p>
            {items.length === 0 ? (
              <p className="ms-docs-empty">Nothing in the vault yet.</p>
            ) : (
              <div className="ms-docs-scroll">
                <table className="ms-docs-table">
                  <thead>
                    <tr>
                      <th scope="col">Document</th>
                      <th scope="col">Scan</th>
                      <th scope="col">Status</th>
                      <th scope="col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((d) => (
                      <tr key={d.id}>
                        <td>
                          <strong>{d.title}</strong>
                          <em>
                            {d.documentNumber} · {d.originalFilename} · {d.category}
                          </em>
                        </td>
                        <td>{scanLabel(d)}</td>
                        <td>
                          <em className={`ms-docs-life ms-docs-life--${d.lifecycle}`}>{d.lifecycle}</em>
                        </td>
                        <td>
                          <div className="ms-docs-table-actions">
                            {d.downloadable ? (
                              <a className="ms-docs-dl" href={`/api/v1/documents/${d.id}/download`}>
                                Download
                              </a>
                            ) : (
                              <span className="ms-docs-blocked">Blocked</span>
                            )}
                            {d.lifecycle !== 'archived' ? (
                              <button
                                type="button"
                                className="ms-docs-arch"
                                disabled={busy}
                                onClick={() => void archive(d.id)}
                              >
                                Archive
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </div>
      </section>

      <section className="ms-docs-zone ms-docs-zone--print" aria-labelledby={`${uid}-tmpl-zone`}>
        <div className="ms-docs-zone-banner">
          <span className="ms-docs-step" aria-hidden="true">
            2
          </span>
          <div>
            <h2 id={`${uid}-tmpl-zone`}>Print templates</h2>
            <p>
              Letterhead, report-card and transcript wording for this school only — not a public website CMS.
              Report PDFs use the active template of each kind.
            </p>
          </div>
        </div>

        <div className="ms-docs-tmpl-split">
          <article className="ms-docs-subcard" aria-labelledby={`${uid}-tmpl-new`}>
            <header className="ms-docs-subcard-head">
              <h3 id={`${uid}-tmpl-new`}>New template</h3>
            </header>
            <form onSubmit={saveTemplate} className="ms-docs-tmpl-fields">
              <div className="ms-docs-tmpl-row">
                <label className="ms-docs-label" htmlFor={`${uid}-tmpl-kind`}>
                  Kind
                  <SelectMenu
                    id={`${uid}-tmpl-kind`}
                    className="ms-input"
                    value={tmplKind}
                    onChange={setTmplKind}
                    disabled={busy}
                    options={[
                      { value: 'letterhead', label: 'Letterhead' },
                      { value: 'report_card', label: 'Report card' },
                      { value: 'transcript', label: 'Transcript' },
                    ]}
                  />
                </label>
                <TextField
                  id={`${uid}-tmpl-name`}
                  label="Template name"
                  value={tmplName}
                  onChange={(e) => setTmplName(e.target.value)}
                  required
                  disabled={busy}
                />
              </div>
              <TextField
                id={`${uid}-tmpl-header`}
                label="Header"
                value={tmplHeader}
                onChange={(e) => setTmplHeader(e.target.value)}
                disabled={busy}
              />
              <label className="ms-field" htmlFor={`${uid}-tmpl-body`}>
                <span className="ms-label">Body</span>
                <textarea
                  id={`${uid}-tmpl-body`}
                  className="ms-input ms-docs-textarea"
                  value={tmplBody}
                  onChange={(e) => setTmplBody(e.target.value)}
                  disabled={busy}
                  rows={4}
                />
              </label>
              <TextField
                id={`${uid}-tmpl-footer`}
                label="Footer"
                value={tmplFooter}
                onChange={(e) => setTmplFooter(e.target.value)}
                disabled={busy}
              />
              <div className="ms-docs-actions">
                <Button type="submit" disabled={busy}>
                  {busy ? 'Saving…' : 'Save active template'}
                </Button>
              </div>
            </form>
          </article>

          <article className="ms-docs-subcard" aria-labelledby={`${uid}-tmpl-saved`}>
            <header className="ms-docs-subcard-head">
              <h3 id={`${uid}-tmpl-saved`}>Saved templates</h3>
            </header>
            <p className="ms-docs-subcard-note">Saving activates this kind and replaces the previous active template.</p>
            {templates.length === 0 ? (
              <p className="ms-docs-empty">No print templates yet.</p>
            ) : (
              <div className="ms-docs-scroll">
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
              </div>
            )}
          </article>
        </div>
      </section>
    </div>
  );
}