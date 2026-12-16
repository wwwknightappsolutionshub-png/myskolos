'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@myskolos/ui';
import { browserApi } from '@/lib/browser-api';

function SignOutIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"
      />
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M16 8l4 4-4 4M9 12h11"
      />
    </svg>
  );
}

export function LogoutButton({
  appearance = 'button',
}: {
  appearance?: 'button' | 'icon';
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function onLogout() {
    setBusy(true);
    try {
      await browserApi('/auth/logout', { method: 'POST', csrf: true });
    } finally {
      router.replace('/welcome');
      router.refresh();
      setBusy(false);
    }
  }

  if (appearance === 'icon') {
    return (
      <button
        type="button"
        className="ms-school-topbar-icon-btn"
        aria-label={busy ? 'Signing out' : 'Sign out'}
        title="Sign out"
        disabled={busy}
        onClick={() => void onLogout()}
      >
        <SignOutIcon />
      </button>
    );
  }

  return (
    <Button type="button" variant="secondary" disabled={busy} onClick={onLogout}>
      {busy ? 'Signing out…' : 'Sign out'}
    </Button>
  );
}
