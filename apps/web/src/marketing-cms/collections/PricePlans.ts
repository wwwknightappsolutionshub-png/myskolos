import type { CollectionConfig } from 'payload';

/** The only price record. Pages point at a row; they do not store the digits. */
export const PricePlans: CollectionConfig = {
  slug: 'price-plans',
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'termAmountKobo', 'yearAmountKobo', '_status'],
    group: 'Content',
  },
  versions: {
    drafts: true,
  },
  access: {
    read: ({ req }) => {
      if (req.user) return true;
      return { _status: { equals: 'published' } };
    },
  },
  fields: [
    { name: 'code', type: 'text', required: true, unique: true, index: true },
    { name: 'name', type: 'text', required: true },
    { name: 'currency', type: 'text', required: true, defaultValue: 'NGN' },
    { name: 'termAmountKobo', type: 'number', required: true, min: 0 },
    { name: 'yearAmountKobo', type: 'number', required: true, min: 0 },
    { name: 'studentCap', type: 'number', required: true, min: 0 },
    {
      name: 'includedLines',
      type: 'array',
      fields: [
        { name: 'text', type: 'text', required: true },
        { name: 'missing', type: 'checkbox', defaultValue: false },
      ],
    },
  ],
};
