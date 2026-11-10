import type { Block } from 'payload';

export const GuideRail: Block = {
  slug: 'guideRail',
  interfaceName: 'GuideRailBlock',
  labels: { singular: 'Guide rail', plural: 'Guide rails' },
  fields: [
    { name: 'anchorId', type: 'text', defaultValue: 'guides' },
    { name: 'kicker', type: 'text' },
    { name: 'heading', type: 'text', required: true },
    {
      name: 'guides',
      type: 'array',
      minRows: 1,
      required: true,
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'body', type: 'textarea', required: true },
        { name: 'linkLabel', type: 'text' },
        { name: 'linkHref', type: 'text' },
      ],
    },
  ],
};
