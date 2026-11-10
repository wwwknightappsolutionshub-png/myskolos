import type { Block } from 'payload';

export const AtlasCarousel: Block = {
  slug: 'atlasCarousel',
  interfaceName: 'AtlasCarouselBlock',
  labels: { singular: 'Atlas carousel', plural: 'Atlas carousels' },
  fields: [
    { name: 'anchorId', type: 'text', defaultValue: 'whole' },
    { name: 'kicker', type: 'text' },
    { name: 'heading', type: 'text', required: true },
    { name: 'lede', type: 'textarea' },
    {
      name: 'lanes',
      type: 'array',
      minRows: 1,
      required: true,
      fields: [
        { name: 'lane', type: 'text', required: true },
        { name: 'title', type: 'text', required: true },
        { name: 'body', type: 'textarea', required: true },
        {
          name: 'tone',
          type: 'select',
          defaultValue: 'paper',
          options: [
            { label: 'Paper', value: 'paper' },
            { label: 'Feature', value: 'feature' },
            { label: 'Ink', value: 'ink' },
          ],
        },
      ],
    },
  ],
};
