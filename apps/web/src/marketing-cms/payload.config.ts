import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { lexicalEditor } from '@payloadcms/richtext-lexical';
import { buildConfig } from 'payload';
import sharp from 'sharp';

import { Users } from './collections/Users';
import { Media } from './collections/Media';
import { Pages } from './collections/Pages';
import { PricePlans } from './collections/PricePlans';
import { Posts } from './collections/Posts';
import { Site } from './globals/Site';

const filename = fileURLToPath(import.meta.url);
const dirname = path.dirname(filename);

const databaseUrl = process.env.MARKETING_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'MARKETING_DATABASE_URL is required (marketing CMS DB only — never school_control or a tenant DB).',
  );
}

/** Public origin of apps/web (Approach A). */
const serverURL = process.env.NEXT_PUBLIC_SERVER_URL || 'http://127.0.0.1:3000';

export default buildConfig({
  serverURL,
  routes: {
    admin: '/wheretogo',
  },
  // Keep CMS cookie name distinct from school/platform sessions (ADR-003 / ADR-018).
  cookiePrefix: 'myskolos-cms',
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname),
      importMapFile: path.resolve(dirname, '../app/(payload)/wheretogo/importMap.js'),
    },
    meta: {
      titleSuffix: ' · MySkolOS Marketing CMS',
    },
    livePreview: {
      breakpoints: [
        { label: 'Mobile', name: 'mobile', width: 375, height: 667 },
        { label: 'Desktop', name: 'desktop', width: 1280, height: 800 },
      ],
    },
  },
  collections: [Users, Media, Pages, Posts, PricePlans],
  globals: [Site],
  editor: lexicalEditor(),
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  db: postgresAdapter({
    pool: {
      connectionString: databaseUrl,
    },
  }),
  sharp,
});
