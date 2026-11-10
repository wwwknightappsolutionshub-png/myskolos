import type { Block } from 'payload';

/** Local-only confirm form — nothing posts to a server in Phase 2. */
export const JoinWaitlist: Block = {
  slug: 'joinWaitlist',
  interfaceName: 'JoinWaitlistBlock',
  labels: { singular: 'Join waitlist', plural: 'Join waitlists' },
  fields: [
    { name: 'anchorId', type: 'text', defaultValue: 'join' },
    { name: 'kicker', type: 'text' },
    { name: 'heading', type: 'text', required: true },
    { name: 'pitch', type: 'textarea' },
    { name: 'panelTitle', type: 'text', required: true },
    { name: 'panelCopy', type: 'textarea' },
    { name: 'submitLabel', type: 'text', defaultValue: 'Join early access' },
    {
      name: 'formNote',
      type: 'textarea',
      defaultValue:
        'By joining, you agree to our Terms of Service and Privacy Policy. This demo form stores nothing on a server — it confirms locally only.',
    },
  ],
};
