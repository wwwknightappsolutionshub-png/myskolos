import type { CollectionConfig } from 'payload';

/** CMS editors only — not school/platform identities (Approach A keeps this separation). */
export const Users: CollectionConfig = {
  slug: 'users',
  auth: {
    tokenExpiration: 60 * 5,
  },
  admin: {
    useAsTitle: 'email',
    group: 'System',
    description: 'Marketing CMS editors. Separate from school and platform auth realms.',
  },
  fields: [
    {
      name: 'name',
      type: 'text',
    },
  ],
};
