import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import '../globals.css';
import './dash.css';
import { fontBody, fontDisplay } from '../fonts';
import { resolveMarketingOrigin } from '@/lib/site-origin';
import { PwaChrome } from '@/components/pwa/PwaChrome';

const { origin } = resolveMarketingOrigin();

export const metadata: Metadata = {
  title: {
    default: 'MySkolOS',
    template: '%s · MySkolOS',
  },
  description:
    'MySkolOS helps Nigerian KG–SSS schools run admissions, academics, fees and portals with database-per-school isolation.',
  metadataBase: new URL(origin),
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: 'MySkolOS',
    statusBarStyle: 'black-translucent',
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '32x32', type: 'image/x-icon' },
      { url: '/pwa/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/pwa/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/pwa/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#00203F',
};

export default function ProductLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${fontBody.variable} ${fontDisplay.variable} ${fontBody.className}`}>
      <body>
        <PwaChrome />
        {children}
      </body>
    </html>
  );
}
