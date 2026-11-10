import type { CollectionConfig } from 'payload';
import { marketingBlocks } from '../blocks';

export const Pages: CollectionConfig = {
  slug: 'pages',
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'slug', 'updatedAt'],
    group: 'Content',
    livePreview: {
      url: ({ data }) => {
        const base = process.env.NEXT_PUBLIC_SERVER_URL || 'http://127.0.0.1:3000';
        const slug = typeof data?.slug === 'string' ? data.slug : '';
        const path = !slug || slug === 'home' ? '/' : `/${slug}`;
        return `${base}/next/preview?path=${encodeURIComponent(path)}&collection=pages&slug=${encodeURIComponent(slug || 'home')}&previewSecret=${encodeURIComponent(process.env.PAYLOAD_SECRET || '')}`;
      },
    },
    preview: (data) => {
      const base = process.env.NEXT_PUBLIC_SERVER_URL || 'http://127.0.0.1:3000';
      const slug = typeof data?.slug === 'string' ? data.slug : '';
      const path = !slug || slug === 'home' ? '/' : `/${slug}`;
      return `${base}/next/preview?path=${encodeURIComponent(path)}&collection=pages&slug=${encodeURIComponent(slug || 'home')}&previewSecret=${encodeURIComponent(process.env.PAYLOAD_SECRET || '')}`;
    },
  },
  versions: {
    drafts: {
      autosave: {
        interval: 800,
      },
    },
  },
  access: {
    read: ({ req }) => {
      // Public API/read for published; authenticated for drafts/preview.
      if (req.user) return true;
      return {
        _status: {
          equals: 'published',
        },
      };
    },
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      required: true,
    },
    {
      name: 'slug',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      admin: {
        description: 'Use "home" for the site root. Approach A: same slugs under apps/web.',
      },
    },
    {
      name: 'excerpt',
      type: 'textarea',
      admin: {
        description: 'SEO / listing summary.',
      },
    },
    {
      name: 'layout',
      type: 'blocks',
      blocks: marketingBlocks,
      required: true,
      minRows: 1,
      admin: {
        description: 'Phase 2 visual canvas: compose landing sections; Live Preview on the right.',
      },
    },
    {
      name: 'seoTitle',
      type: 'text',
      admin: { position: 'sidebar' },
    },
    {
      name: 'seoDescription',
      type: 'textarea',
      admin: { position: 'sidebar' },
    },
  ],
};
