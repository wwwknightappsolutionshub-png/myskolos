import { ImageResponse } from 'next/og';
import { MYSKOLOS_TAGLINE } from '@/marketing-cms/hero-v6-defaults';

export const runtime = 'edge';

export const alt = `MySkolOS — ${MYSKOLOS_TAGLINE}`;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function MarketingOpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '64px 72px',
          background: 'linear-gradient(135deg, #00203F 0%, #004E89 48%, #007EA7 100%)',
          color: '#f5f9fc',
          fontFamily: 'system-ui, Segoe UI, sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <div
            style={{
              width: 72,
              height: 72,
              borderRadius: 16,
              background: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 36,
              fontWeight: 800,
              color: '#00203F',
            }}
          >
            M
          </div>
          <span style={{ fontSize: 48, fontWeight: 800, letterSpacing: '-0.03em' }}>MySkolOS</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 900 }}>
          <p
            style={{
              margin: 0,
              fontSize: 56,
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: '-0.03em',
            }}
          >
            Stop reconciling versions.
          </p>
          <p
            style={{
              margin: 0,
              fontSize: 44,
              fontWeight: 700,
              lineHeight: 1.12,
              color: '#9ec5dc',
            }}
          >
            Unify your school system.
          </p>
        </div>
        <p
          style={{
            margin: 0,
            fontSize: 28,
            fontWeight: 700,
            letterSpacing: '0.02em',
            color: '#e8f4fa',
          }}
        >
          {MYSKOLOS_TAGLINE}
        </p>
      </div>
    ),
    { ...size },
  );
}