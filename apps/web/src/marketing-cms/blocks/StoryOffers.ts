import type { Block } from 'payload';

export const StoryOffers: Block = {
  slug: 'storyOffers',
  interfaceName: 'StoryOffersBlock',
  labels: { singular: 'Offer cards', plural: 'Offer cards' },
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
      ],
    },
  ],
};
