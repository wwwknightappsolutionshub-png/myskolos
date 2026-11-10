import { withPayload } from '@payloadcms/next/withPayload';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@myskolos/ui'],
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
};

/** Approach A: Payload marketing CMS inside apps/web; MARKETING_* DB stays separate. */
export default withPayload(nextConfig, { devBundleServerPackages: false });
