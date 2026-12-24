import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import { fontBody, fontDisplay } from '../fonts';
import './landing.css';
import './frontend.css';
import './responsive.css';
import { PwaChrome } from '@/components/pwa/PwaChrome';
import { MarketingAnalyticsGate } from '@/components/marketing/MarketingAnalyticsGate';
import { MarketingOrganizationJsonLd } from '@/components/marketing/MarketingJsonLd';
import { marketingSiteMetadata } from '@/components/marketing/page-meta';
import { MARKETING_DEFAULT_DESCRIPTION } from '@/lib/marketing-keywords';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  ...marketingSiteMetadata(),
  title: {
    default: 'MySkolOS',
    template: '%s · MySkolOS',
  },
  description: MARKETING_DEFAULT_DESCRIPTION,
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

/** Payload-driven public marketing (Approach A absorb). */
export default function CmsSiteLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-NG" className={`${fontBody.variable} ${fontDisplay.variable} ${fontBody.className}`}>
      <body>
        <MarketingOrganizationJsonLd />
        <MarketingAnalyticsGate />
        <PwaChrome />
        {children}
      </body>
    </html>
  );
}