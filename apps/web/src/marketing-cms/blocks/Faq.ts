import type { Block } from 'payload';

export const Faq: Block = {
  slug: 'faq',
  interfaceName: 'FaqBlock',
  labels: { singular: 'FAQ', plural: 'FAQs' },
  fields: [
    { name: 'anchorId', type: 'text', defaultValue: 'faq' },
    { name: 'kicker', type: 'text' },
    {
      name: 'heading',
      type: 'text',
      defaultValue: 'Frequently asked questions',
    },
    { name: 'headingEmphasis', type: 'text' },
    { name: 'lede', type: 'textarea' },
    {
      name: 'items',
      type: 'array',
      minRows: 1,
      fields: [
        { name: 'question', type: 'text', required: true },
        { name: 'answer', type: 'textarea', required: true },
      ],
    },
  ],
};
