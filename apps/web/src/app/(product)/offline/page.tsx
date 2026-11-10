import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Offline',
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <main id="main" tabIndex={-1} style={{ maxWidth: '36rem', margin: '3rem auto', padding: '1.25rem' }}>
      <p className="ms-display" style={{ fontSize: '1.5rem', color: 'var(--ms-navy, #00203F)', margin: '0 0 0.75rem' }}>
        You are offline
      </p>
      <h1 style={{ fontSize: '1.35rem', margin: '0 0 0.75rem' }}>School records are not stored on this device</h1>
      <p style={{ color: 'var(--ms-muted, #52697d)', lineHeight: 1.5 }}>
        MySkolOS does not keep pupil, fee, or result data for offline use. Reconnect to the network,
        then open this school’s own sign-in address. Another school’s icon will not open this
        workspace.
      </p>
      <p style={{ marginTop: '1.25rem' }}>
        <Link href="/login">Try sign-in</Link>
        {' · '}
        <Link href="/">Public site</Link>
      </p>
    </main>
  );
}
