'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';
import { CtrlCard, CtrlPage } from '../ctrl-kit';
import type { ControlBundle } from '../control-data';

const PHOTO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const PHOTO_MAX_BYTES = 2 * 1024 * 1024;

function validatePhoto(file: File): string | null {
  if (!PHOTO_TYPES.has(file.type)) return 'Choose a PNG, JPEG, or WebP image.';
  if (file.size > PHOTO_MAX_BYTES) return 'Photo must be 2 MB or smaller.';
  return null;
}

export function ProfileClient({ data }: { data: ControlBundle }) {
  const [photoDocumentId, setPhotoDocumentId] = useState<string | null>(data.me.photoDocumentId);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [remotePreview, setRemotePreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (localPreview) URL.revokeObjectURL(localPreview);
    };
  }, [localPreview]);

  useEffect(() => {
    if (localPreview || !photoDocumentId) {
      setRemotePreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }
    let cancelled = false;
    const created: { url: string | null } = { url: null };
    void (async () => {
      const res = await fetch(`/api/v1/documents/${photoDocumentId}/download`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (cancelled) return;
      if (!res.ok) return;
      const blob = await res.blob();
      if (cancelled) return;
      created.url = URL.createObjectURL(blob);
      setRemotePreview(created.url);
    })();
    return () => {
      cancelled = true;
      if (created.url) URL.revokeObjectURL(created.url);
    };
  }, [photoDocumentId, localPreview]);

  const previewSrc = localPreview ?? remotePreview;

  async function uploadPhoto(file: File) {
    const invalid = validatePhoto(file);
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
    try {
      const form = new FormData();
      form.append('file', file);
      const up = await browserApi('/school/control-centre/photo', { method: 'POST', body: form });
      const json = (await up.json()) as { photoDocumentId?: string; message?: string };
      if (!up.ok || !json.photoDocumentId) throw new Error(json.message ?? 'Could not upload photo');
      setPhotoDocumentId(json.photoDocumentId);
      setOk('Photo saved.');
    } catch (err) {
      setLocalPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setError(err instanceof Error ? err.message : 'Could not upload photo');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <CtrlPage
      title="My profile"
      detail="Your photo for your staff ID card, and payroll information tied to your own account."
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      {ok ? <Alert tone="info">{ok}</Alert> : null}
      <p className="ms-ccpg-kicker">My photo</p>
      <CtrlCard>
        <div className="ms-ccpg-photo">
          <div className={`ms-ccpg-avatar${previewSrc ? ' has-img' : ''}`}>
            {previewSrc ? (
              // eslint-disable-next-line @next/next/no-img-element -- private download blob, not a public asset
              <img src={previewSrc} alt="Your staff photo" />
            ) : (
              'No photo'
            )}
          </div>
          <div>
            <button
              type="button"
              className="ms-led-secondary"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              Upload photo
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="ms-ccpg-file-input"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void uploadPhoto(file);
              }}
            />
            <p className="ms-ccpg-muted">A clear, recent passport photo. PNG, JPEG, or WebP. Up to 2 MB.</p>
          </div>
        </div>
      </CtrlCard>
      <p className="ms-ccpg-kicker">Bank verification number</p>
      <CtrlCard>
        <strong>Not collected</strong>
        <p className="ms-ccpg-muted">
          MySkolOS does not collect a Bank Verification Number. Payroll stays on the approved offline path.
        </p>
      </CtrlCard>
    </CtrlPage>
  );
}
