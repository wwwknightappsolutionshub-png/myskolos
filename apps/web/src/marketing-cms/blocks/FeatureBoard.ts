import type { Block } from 'payload';

export const FeatureBoard: Block = {
  slug: 'featureBoard',
  interfaceName: 'FeatureBoardBlock',
  labels: { singular: 'Feature board', plural: 'Feature boards' },
  fields: [
    { name: 'anchorId', type: 'text', defaultValue: 'feature-board' },
    {
      name: 'panels',
      type: 'array',
      minRows: 1,
      required: true,
      fields: [
        { name: 'key', type: 'text', required: true, admin: { description: 'Stable tab id, e.g. fees' } },
        { name: 'tabLabel', type: 'text', required: true },
        { name: 'kicker', type: 'text' },
        { name: 'title', type: 'text', required: true },
        { name: 'body', type: 'textarea', required: true },
        { name: 'ctaLabel', type: 'text' },
        { name: 'ctaHref', type: 'text' },
        {
          name: 'steps',
          type: 'array',
          fields: [{ name: 'label', type: 'text', required: true }],
        },
      ],
    },
  ],
};
