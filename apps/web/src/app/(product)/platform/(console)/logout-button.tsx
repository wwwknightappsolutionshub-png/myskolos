'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

export function PlatformLogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function onLogout() {
    setBusy(true);
    try {
      await browserApi('/platform/auth/logout', { method: 'POST', csrf: true });
    } finally {
      router.replace('/engine/welcome');
      router.refresh();
      setBusy(false);
    }
  }

  return (
    <Button type="button" variant="secondary" disabled={busy} onClick={onLogout}>
      {busy ? 'Signing out…' : 'Sign out'}
    </Button>
  );
}
