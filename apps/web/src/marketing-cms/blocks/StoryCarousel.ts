import type { Block } from 'payload';

export const StoryCarousel: Block = {
  slug: 'storyCarousel',
  interfaceName: 'StoryCarouselBlock',
  labels: { singular: 'Story carousel', plural: 'Story carousels' },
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
