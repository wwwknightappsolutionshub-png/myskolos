import type { Block } from 'payload';

export const SpineSection: Block = {
  slug: 'spineSection',
  interfaceName: 'SpineSectionBlock',
  labels: { singular: 'Spine section', plural: 'Spine sections' },
  fields: [
    { name: 'anchorId', type: 'text', defaultValue: 'platform' },
    { name: 'kicker', type: 'text' },
    { name: 'heading', type: 'text', required: true },
    { name: 'lede', type: 'textarea' },
    {
      name: 'panels',
      type: 'array',
      minRows: 1,
      maxRows: 2,
      required: true,
      fields: [
        { name: 'tag', type: 'text', required: true },
        { name: 'title', type: 'text', required: true },
        { name: 'body', type: 'textarea', required: true },
        {
          name: 'ticks',
          type: 'array',
          fields: [
            { name: 'label', type: 'text', required: true },
            { name: 'value', type: 'text', required: true },
            { name: 'live', type: 'checkbox', defaultValue: false },
          ],
        },
        {
          name: 'cascade',
          type: 'array',
          labels: { singular: 'Cascade step', plural: 'Cascade steps' },
          fields: [{ name: 'label', type: 'text', required: true }],
        },
        { name: 'ctaLabel', type: 'text' },
        { name: 'ctaHref', type: 'text' },
      ],
    },
  ],
};
