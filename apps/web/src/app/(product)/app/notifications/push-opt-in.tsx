'use client';

import { useEffect, useState } from 'react';
import { Alert, Button } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

/**
 * Explicit Web Push opt-in. Denial or missing browser support never blocks sign-in.
 */
export function PushOptIn() {
  const [status, setStatus] = useState<'idle' | 'off' | 'on' | 'denied' | 'unavailable'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      setStatus('unavailable');
      return;
    }
    if (Notification.permission === 'denied') {
      setStatus('denied');
      return;
    }
    void (async () => {
      const res = await browserApi('/push/devices', { method: 'GET', csrf: false });
      if (!res.ok) {
        setStatus('off');
        return;
      }
      const data = (await res.json()) as { devices?: unknown[] };
      setStatus((data.devices?.length ?? 0) > 0 ? 'on' : 'off');
    })();
  }, []);

  async function enable() {
    setError(null);
    setNote(null);
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      setStatus('unavailable');
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setStatus('denied');
      return;
    }
    const vapidRes = await browserApi('/push/vapid-public', { method: 'GET', csrf: false });
    if (!vapidRes.ok) {
      setError('Could not load push settings.');
      return;
    }
    const vapid = (await vapidRes.json()) as { enabled?: boolean; publicKey?: string | null };
    if (!vapid.enabled) {
      setNote('The platform has not turned on Web Push yet.');
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    let subscription: PushSubscription | null = null;
    if (vapid.publicKey) {
      const key = urlBase64ToUint8Array(vapid.publicKey);
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key.buffer.slice(key.byteOffset, key.byteOffset + key.byteLength),
      });
    }
    const json = subscription?.toJSON();
    const endpoint = json?.endpoint;
    const p256dh = json?.keys?.p256dh;
    const auth = json?.keys?.auth;
    if (!endpoint || !p256dh || !auth) {
      setNote(
        'This browser did not return a push subscription. Lab registration still works from the API; live Android/iOS send is not claimed.',
      );
      setStatus('off');
      return;
    }
    const res = await browserApi('/push/devices', {
      method: 'POST',
      body: JSON.stringify({ endpoint, keys: { p256dh, auth } }),
    });
    if (!res.ok) {
      const err = (await res.json()) as { message?: string; code?: string };
      setError(err.message ?? err.code ?? 'Could not save this device.');
      return;
    }
    setStatus('on');
  }

  if (status === 'idle') return null;

  return (
    <section className="ms-desk-panel" aria-labelledby="push-opt-in-heading">
      <h2 id="push-opt-in-heading" style={{ marginTop: 0 }}>
        Device alerts
      </h2>
      <p style={{ color: 'var(--ms-muted)' }}>
        Optional lock-screen alerts with a generic title only (no marks, fees, or child names). You
        can skip this; sign-in still works.
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {note ? <Alert tone="info">{note}</Alert> : null}
      {status === 'unavailable' ? (
        <p>This browser does not support Web Push.</p>
      ) : status === 'denied' ? (
        <p>Alerts are off in the browser. That does not block using the school app.</p>
      ) : status === 'on' ? (
        <p>This device is registered for generic school alerts.</p>
      ) : (
        <Button type="button" variant="secondary" onClick={() => void enable()}>
          Turn on device alerts
        </Button>
      )}
    </section>
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}
