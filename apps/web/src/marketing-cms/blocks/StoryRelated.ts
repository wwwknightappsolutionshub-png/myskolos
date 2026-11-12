import type { Block } from 'payload';

export const StoryRelated: Block = {
  slug: 'storyRelated',
  interfaceName: 'StoryRelatedBlock',
  labels: { singular: 'Related links', plural: 'Related links' },
  fields: [
    { name: 'heading', type: 'text', required: true },
    {
      name: 'cards',
      type: 'array',
      minRows: 1,
      required: true,
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'body', type: 'textarea', required: true },
        { name: 'href', type: 'text', required: true },
        { name: 'linkLabel', type: 'text', defaultValue: 'Learn more →' },
      ],
    },
  ],
};
