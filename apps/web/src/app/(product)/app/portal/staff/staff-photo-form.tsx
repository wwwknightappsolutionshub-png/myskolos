'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { Alert } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

export function StaffPhotoForm() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await browserApi('/portal/staff/photo', { method: 'POST', body, csrf: true });
      const data = (await res.json()) as { message?: string; code?: string };
      if (!res.ok) {
        setError(data.message || data.code || 'Photo was not saved');
        return;
      }
      setMessage('Photo saved.');
      window.location.reload();
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  function onPick(ev: ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0];
    if (!file) {
      setError('Choose a JPEG or PNG from this device.');
      return;
    }
    void upload(file);
  }

  return (
    <div className="ms-about-photo-form">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="info">{message}</Alert> : null}
      <input
        ref={inputRef}
        id="about-photo-file"
        className="ms-about-photo-input"
        type="file"
        name="photo"
        accept="image/jpeg,image/png,image/webp"
        disabled={busy}
        onChange={onPick}
      />
      <label htmlFor="about-photo-file" className={busy ? 'ms-about-photo-btn is-busy' : 'ms-about-photo-btn'}>
        {busy ? 'Uploading…' : 'Change photo'}
      </label>
    </div>
  );
}
