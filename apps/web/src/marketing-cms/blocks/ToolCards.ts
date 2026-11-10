import type { Block } from 'payload';

export const ToolCards: Block = {
  slug: 'toolCards',
  interfaceName: 'ToolCardsBlock',
  labels: { singular: 'Tool cards', plural: 'Tool cards' },
  fields: [
    {
      name: 'cards',
      type: 'array',
      minRows: 1,
      required: true,
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'body', type: 'textarea', required: true },
        { name: 'href', type: 'text', required: true },
        { name: 'linkLabel', type: 'text', defaultValue: 'Open the tool →' },
      ],
    },
  ],
};
