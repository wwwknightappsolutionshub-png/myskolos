'use client';

import { FormEvent, useMemo, useState } from 'react';
import { Alert, TextField } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { CtrlCard, CtrlPage } from '../ctrl-kit';

type Page = {
  id: string;
  slug: string;
  title: string;
  draftBody: string;
  publishedBody: string | null;
  status: string;
  coverDocumentId: string | null;
};

type Bundle = {
  pages: Page[];
  seo: { siteTitle: string; siteDescription: string; robotsIndex: boolean };
  events: Array<{ action: string; at: string | null; actor: string }>;
};

const SLUG_LABEL: Record<string, string> = {
  home: 'Home',
  about: 'About',
  leadership: 'Leadership',
  admissions: 'Admissions',
};

export function WebsiteClient({ initial }: { initial: Bundle }) {
  const [bundle, setBundle] = useState(initial);
  const [selectedId, setSelectedId] = useState(initial.pages[0]?.id ?? '');
  const page = useMemo(
    () => bundle.pages.find((p) => p.id === selectedId) ?? bundle.pages[0],
    [bundle.pages, selectedId],
  );
  const [title, setTitle] = useState(page?.title ?? '');
  const [body, setBody] = useState(page?.draftBody ?? '');
  const [siteTitle, setSiteTitle] = useState(bundle.seo.siteTitle);
  const [siteDescription, setSiteDescription] = useState(bundle.seo.siteDescription);
  const [robotsIndex, setRobotsIndex] = useState(bundle.seo.robotsIndex);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function apply(next: Bundle, keepId?: string) {
    setBundle(next);
    const id = keepId && next.pages.some((p) => p.id === keepId) ? keepId : next.pages[0]?.id ?? '';
    setSelectedId(id);
    const sel = next.pages.find((p) => p.id === id);
    setTitle(sel?.title ?? '');
    setBody(sel?.draftBody ?? '');
    setSiteTitle(next.seo.siteTitle);
    setSiteDescription(next.seo.siteDescription);
    setRobotsIndex(next.seo.robotsIndex);
  }

  function select(id: string) {
    const sel = bundle.pages.find((p) => p.id === id);
    setSelectedId(id);
    setTitle(sel?.title ?? '');
    setBody(sel?.draftBody ?? '');
  }

  async function savePage(e: FormEvent) {
    e.preventDefault();
    if (!page) return;
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/websites/pages/${page.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title, body }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        setError(err.message ?? 'Unable to save draft');
        return;
      }
      apply((await res.json()) as Bundle, page.id);
      setMessage('Draft saved');
    } finally {
      setBusy(false);
    }
  }

  async function lifecycle(kind: 'publish' | 'unpublish') {
    if (!page) return;
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi(`/websites/pages/${page.id}/${kind}`, { method: 'POST', body: '{}' });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        setError(err.message ?? `Unable to ${kind}`);
        return;
      }
      apply((await res.json()) as Bundle, page.id);
      setMessage(kind === 'publish' ? 'Page published' : 'Page unpublished');
    } finally {
      setBusy(false);
    }
  }

  async function saveSeo(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await browserApi('/websites/seo', {
        method: 'PATCH',
        body: JSON.stringify({ siteTitle, siteDescription, robotsIndex }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        setError(err.message ?? 'Unable to save SEO');
        return;
      }
      apply((await res.json()) as Bundle, page?.id);
      setMessage('Search listing saved');
    } finally {
      setBusy(false);
    }
  }

  async function uploadCover(file: File | undefined) {
    if (!page || !file) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await browserApi(`/websites/pages/${page.id}/cover`, { method: 'POST', body: form });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        setError(err.message ?? 'Unable to upload cover');
        return;
      }
      apply((await res.json()) as Bundle, page.id);
      setMessage('Cover saved. It appears on the public page only after you publish.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <CtrlPage
      title="School website"
      detail="Pages for this school host only. Do not publish pupil names or photos. The MySkolOS marketing site is separate."
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}
      <p>
        Public address:{' '}
        <a className="ms-ccpg-link" href="/site" target="_blank" rel="noreferrer">
          /site
        </a>
      </p>

      <CtrlCard>
        <form className="ms-hostel-stack" onSubmit={(e) => void saveSeo(e)}>
          <h2 className="ms-ccpg-h2">Search listing</h2>
          <TextField id="seo-title" label="Public title" value={siteTitle} onChange={(e) => setSiteTitle(e.target.value)} />
          <label className="ms-ccpg-label">
            Short description
            <textarea className="ms-input" value={siteDescription} onChange={(e) => setSiteDescription(e.target.value)} rows={3} />
          </label>
          <label className="ms-ccpg-label">
            <input type="checkbox" checked={robotsIndex} onChange={(e) => setRobotsIndex(e.target.checked)} /> Allow search engines to list published pages
          </label>
          <button type="submit" className="ms-led-primary" disabled={busy}>
            Save listing
          </button>
        </form>
      </CtrlCard>

      <CtrlCard>
        <h2 className="ms-ccpg-h2">Pages</h2>
        <div className="ms-table-wrap">
          <table className="ms-hostel-table">
            <thead>
              <tr>
                <th>Page</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {bundle.pages.map((p) => (
                <tr key={p.id}>
                  <td>{SLUG_LABEL[p.slug] ?? p.slug}</td>
                  <td>{p.status}</td>
                  <td>
                    <button type="button" className="ms-led-secondary" onClick={() => select(p.id)}>
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CtrlCard>

      {page ? (
        <CtrlCard>
          <form className="ms-hostel-stack" onSubmit={(e) => void savePage(e)}>
            <h2 className="ms-ccpg-h2">
              {SLUG_LABEL[page.slug] ?? page.slug} · {page.status}
            </h2>
            <TextField id="pg-title" label="Heading" value={title} onChange={(e) => setTitle(e.target.value)} required />
            <label className="ms-ccpg-label">
              Page text
              <textarea className="ms-input" value={body} onChange={(e) => setBody(e.target.value)} rows={8} />
            </label>
            <p className="ms-ccpg-muted">
              Simple formatting is allowed. Scripts are removed. Do not name pupils or attach pupil photos.
            </p>
            <label className="ms-ccpg-label">
              Cover image (JPEG or PNG)
              <input
                type="file"
                accept="image/jpeg,image/png"
                onChange={(e) => void uploadCover(e.target.files?.[0])}
              />
            </label>
            <button type="submit" className="ms-led-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save draft'}
            </button>
            <button type="button" className="ms-led-primary" disabled={busy} onClick={() => void lifecycle('publish')}>
              Publish
            </button>
            {page.status === 'published' ? (
              <button type="button" className="ms-led-secondary" disabled={busy} onClick={() => void lifecycle('unpublish')}>
                Unpublish
              </button>
            ) : null}
          </form>
        </CtrlCard>
      ) : (
        <p>No pages loaded.</p>
      )}

      {bundle.events.length > 0 ? (
        <CtrlCard>
          <h2 className="ms-ccpg-h2">Publish history</h2>
          <ul>
            {bundle.events.map((e, i) => (
              <li key={`${e.at}-${i}`}>
                {e.action} · {e.actor} · {e.at}
              </li>
            ))}
          </ul>
        </CtrlCard>
      ) : null}
    </CtrlPage>
  );
}
