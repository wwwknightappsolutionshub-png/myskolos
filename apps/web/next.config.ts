import { withPayload } from '@payloadcms/next/withPayload';
import type { NextConfig } from 'next';
import { PRIVATE_ROBOTS_HEADER } from './src/lib/crawler-policy';
import { MARKETING_CMS_ADMIN_PATH } from './src/lib/marketing-cms-admin-path';

const privateRobotsHeaders = [
  { key: 'X-Robots-Tag', value: PRIVATE_ROBOTS_HEADER },
  { key: 'Cache-Control', value: 'private, no-store' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  eslint: { ignoreDuringBuilds: true },
  // Demo VPS image build — run `pnpm --filter @myskolos/web typecheck` in CI for full TS gate.
  typescript: { ignoreBuildErrors: true },
  transpilePackages: ['@myskolos/ui', '@myskolos/contracts'],
  experimental: {
    // Smaller client bundles for commonly used packages (faster route hydration).
    optimizePackageImports: ['@myskolos/ui'],
  },
  // Local multi-host browser E2E (*.test.localhost → loopback). Production uses real hosts.
  allowedDevOrigins: [
    'school-a.test.localhost',
    'school-b.test.localhost',
    'school-suspended.test.localhost',
    'accept-a.lab.localhost',
    'accept-b.lab.localhost',
    'localhost',
    '127.0.0.1',
  ],
  images: {
    localPatterns: [{ pathname: '/api/media/file/**' }],
  },
  async headers() {
    return [
      { source: '/welcome', headers: privateRobotsHeaders },
      { source: '/welcome/:path*', headers: privateRobotsHeaders },
      { source: '/engine/:path*', headers: privateRobotsHeaders },
      { source: '/platform/:path*', headers: privateRobotsHeaders },
      { source: '/app/:path*', headers: privateRobotsHeaders },
      { source: '/onboarding/:path*', headers: privateRobotsHeaders },
      { source: '/staff/invitations/:path*', headers: privateRobotsHeaders },
      { source: MARKETING_CMS_ADMIN_PATH, headers: privateRobotsHeaders },
      { source: `${MARKETING_CMS_ADMIN_PATH}/:path*`, headers: privateRobotsHeaders },
      { source: '/api/:path*', headers: [{ key: 'X-Robots-Tag', value: PRIVATE_ROBOTS_HEADER }] },
    ];
  },
};

/** Approach A: Payload marketing CMS inside apps/web; MARKETING_* DB stays separate. */
export default withPayload(nextConfig, { devBundleServerPackages: false });