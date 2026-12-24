import Link from 'next/link';
import { BrandMark } from '@myskolos/ui';
import { fontDisplay } from '../fonts';

export default function ProductNotFound() {
  return (
    <main
      className="ms-mod"
      style={{
        minHeight: '70vh',
        display: 'grid',
        placeItems: 'center',
        padding: '2.5rem 1.25rem',
        textAlign: 'center',
      }}
    >
      <div style={{ maxWidth: '32rem' }}>
        <BrandMark size={56} />
        <p
          style={{
            margin: '1rem 0 0',
            fontSize: '0.8rem',
            fontWeight: 800,
            letterSpacing: '0.18em',
            color: 'var(--ms-action)',
          }}
        >
          404
        </p>
        <h1 className={`${fontDisplay.className} ms-display`} style={{ color: 'var(--ms-navy)', margin: '0.5rem 0' }}>
          Page not found
        </h1>
        <p style={{ color: 'var(--ms-muted)', lineHeight: 1.65 }}>
          This URL is not registered in the school or platform app. Check the address or return to a
          known entry point.
        </p>
        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', marginTop: '1.25rem', flexWrap: 'wrap' }}>
          <Link href="/welcome" style={{ fontWeight: 700, color: 'var(--ms-navy)' }}>
            Sign in
          </Link>
          <Link href="/" style={{ fontWeight: 700, color: 'var(--ms-action)' }}>
            Marketing home
          </Link>
        </div>
      </div>
    </main>
  );
}