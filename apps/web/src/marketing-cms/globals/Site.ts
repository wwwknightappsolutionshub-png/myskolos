import type { GlobalConfig } from 'payload';

export const Site: GlobalConfig = {
  slug: 'site',
  label: 'Site settings',
  admin: {
    group: 'Globals',
    description: 'Nav/footer globals — Approach A will map these into apps/web shell.',
  },
  access: {
    read: () => true,
  },
  fields: [
    {
      name: 'siteName',
      type: 'text',
      required: true,
      defaultValue: 'MySkolOS',
    },
    {
      name: 'topbar',
      type: 'text',
      defaultValue: 'More of your school, connected. Admissions, fees, homework and everyday operations.',
    },
    {
      name: 'nav',
      type: 'array',
      labels: { singular: 'Nav link', plural: 'Nav links' },
      fields: [
        { name: 'label', type: 'text', required: true },
        { name: 'href', type: 'text', required: true },
      ],
    },
    {
      name: 'footerLinks',
      type: 'array',
      labels: { singular: 'Footer link', plural: 'Footer links' },
      fields: [
        { name: 'label', type: 'text', required: true },
        { name: 'href', type: 'text', required: true },
      ],
    },
    {
      name: 'footerModules',
      type: 'array',
      labels: { singular: 'Module link', plural: 'Module links' },
      admin: {
        description: 'Secondary footer row (feature deep-links). Shown on every public page.',
      },
      fields: [
        { name: 'label', type: 'text', required: true },
        { name: 'href', type: 'text', required: true },
      ],
    },
    {
      name: 'footerNote',
      type: 'text',
      defaultValue: 'Built for schools that want one clear record',
    },
    {
      name: 'footerFine',
      type: 'text',
      defaultValue: '',
    },
  ],
};
