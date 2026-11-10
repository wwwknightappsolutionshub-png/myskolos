'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { CtrlPage, patchControl } from '../ctrl-kit';
import type { ControlBundle } from '../control-data';
import { schoolLogoSrc, validateSchoolLogoFile } from './school-logo';

export function SchoolDetailsClient({ data }: { data: ControlBundle }) {
  const [name, setName] = useState(data.profile?.displayName ?? '');
  const [motto, setMotto] = useState(data.profile?.motto ?? '');
  const [address, setAddress] = useState(data.profile?.addressLine1 ?? '');
  const [phone, setPhone] = useState(data.profile?.phone ?? '');
  const [email, setEmail] = useState(data.profile?.email ?? '');
  const [logoDocumentId, setLogoDocumentId] = useState<string | null>(
    data.profile?.logoDocumentId ?? null,
  );
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [remotePreview, setRemotePreview] = useState<string | null>(null);
  const [previewBroken, setPreviewBroken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (localPreview) URL.revokeObjectURL(localPreview);
    };
  }, [localPreview]);

  useEffect(() => {
    if (localPreview || !logoDocumentId) {
      setRemotePreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }
    let cancelled = false;
    const created: { url: string | null } = { url: null };
    void (async () => {
      const res = await fetch(schoolLogoSrc(logoDocumentId, null) ?? '', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (cancelled) return;
      if (!res.ok) {
        setPreviewBroken(true);
        return;
      }
      const blob = await res.blob();
      if (cancelled) return;
      created.url = URL.createObjectURL(blob);
      setRemotePreview(created.url);
      setPreviewBroken(false);
    })();
    return () => {
      cancelled = true;
      if (created.url) URL.revokeObjectURL(created.url);
    };
  }, [logoDocumentId, localPreview]);

  const previewSrc = localPreview ?? remotePreview;

  async function saveProfile(nextLogoId: string | null = logoDocumentId) {
    await patchControl({
      displayName: name,
      motto: motto || null,
      addressLine1: address || null,
      phone: phone || null,
      email: email || null,
      logoDocumentId: nextLogoId,
    });
  }

  async function save() {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await saveProfile();
      setOk('Saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  async function uploadLogo(file: File) {
    const invalid = validateSchoolLogoFile(file);
    if (invalid) {
      setError(invalid);
      setOk(null);
      return;
    }
    setBusy(true);
    setError(null);
    setOk(null);
    const objectUrl = URL.createObjectURL(file);
    setLocalPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return objectUrl;
    });
    setPreviewBroken(false);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('title', 'School logo');
      form.append('category', 'general');
      form.append('ownerType', 'school');
      const up = await browserApi('/documents', { method: 'POST', body: form });
      const uploaded = (await up.json()) as { document?: { id: string }; message?: string };
      if (!up.ok || !uploaded.document?.id) throw new Error(uploaded.message ?? 'Upload failed');
      await saveProfile(uploaded.document.id);
      setLogoDocumentId(uploaded.document.id);
      setOk('Logo saved.');
    } catch (err) {
      setLocalPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setError(err instanceof Error ? err.message : 'Could not upload logo');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <CtrlPage title="School details" detail="Basic information and branding shown across the app.">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {ok ? <Alert tone="info">{ok}</Alert> : null}
      <label className="ms-ccpg-label">Logo</label>
      <div className="ms-ccpg-photo">
        <div className={`ms-ccpg-avatar${previewSrc ? ' has-img' : ''}`}>
          {previewSrc ? (
            // eslint-disable-next-line @next/next/no-img-element -- school-private download, not a public static asset
            <img
              src={previewSrc}
              alt="School logo"
              onError={() => {
                if (localPreview) return;
                setPreviewBroken(true);
                setRemotePreview((prev) => {
                  if (prev) URL.revokeObjectURL(prev);
                  return null;
                });
              }}
            />
          ) : logoDocumentId ? (
            'Saved, but the picture cannot be shown yet'
          ) : (
            'No logo'
          )}
        </div>
        <div>
          <label className="ms-led-secondary ms-ccpg-file">
            Upload logo
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void uploadLogo(file);
              }}
            />
          </label>
          <p className="ms-ccpg-muted">PNG, JPEG, or WebP. Up to 2 MB.</p>
        </div>
      </div>
      <label className="ms-ccpg-label">
        School name
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="ms-ccpg-label">
        Motto (optional)
        <input value={motto} onChange={(e) => setMotto(e.target.value)} />
      </label>
      <label className="ms-ccpg-label">
        Address (optional)
        <input value={address} onChange={(e) => setAddress(e.target.value)} />
      </label>
      <label className="ms-ccpg-label">
        Phone
        <input value={phone} onChange={(e) => setPhone(e.target.value)} />
      </label>
      <label className="ms-ccpg-label">
        Email
        <input value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <button type="button" className="ms-led-primary" disabled={busy} onClick={() => void save()}>
        Save
      </button>
      <hr className="ms-ccpg-rule" />
      <h2 className="ms-ccpg-h2">School web address</h2>
      <p>
        <strong>{data.host}</strong>
      </p>
      <p className="ms-ccpg-muted">
        Families use this address to find your school. It is also the school code students type to sign
        in. Changing it is done by the MySkolOS platform team.
      </p>
      <a className="ms-ccpg-link" href="/site" target="_blank" rel="noreferrer">
        View your school’s public website
      </a>
    </CtrlPage>
  );
}
