import type { CollectionConfig } from 'payload';
import { marketingLexical } from '../editors/marketingLexical';

export const Posts: CollectionConfig = {
  slug: 'posts',
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'slug', 'publishedAt', 'updatedAt'],
    group: 'Content',
    livePreview: {
      url: ({ data }) => {
        const base = process.env.NEXT_PUBLIC_SERVER_URL || 'http://127.0.0.1:3000';
        const slug = typeof data?.slug === 'string' ? data.slug : '';
        const path = `/blog/${slug}`;
        return `${base}/next/preview?path=${encodeURIComponent(path)}&collection=posts&slug=${encodeURIComponent(slug)}&previewSecret=${encodeURIComponent(process.env.PAYLOAD_SECRET || '')}`;
      },
    },
    preview: (data) => {
      const base = process.env.NEXT_PUBLIC_SERVER_URL || 'http://127.0.0.1:3000';
      const slug = typeof data?.slug === 'string' ? data.slug : '';
      const path = `/blog/${slug}`;
      return `${base}/next/preview?path=${encodeURIComponent(path)}&collection=posts&slug=${encodeURIComponent(slug)}&previewSecret=${encodeURIComponent(process.env.PAYLOAD_SECRET || '')}`;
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
    },
    {
      name: 'publishedAt',
      type: 'date',
      admin: {
        date: {
          pickerAppearance: 'dayAndTime',
        },
        position: 'sidebar',
      },
    },
    {
      name: 'excerpt',
      type: 'textarea',
    },
    {
      name: 'coverImage',
      type: 'upload',
      relationTo: 'media',
    },
    {
      name: 'body',
      type: 'richText',
      required: true,
      editor: marketingLexical,
    },
  ],
};
