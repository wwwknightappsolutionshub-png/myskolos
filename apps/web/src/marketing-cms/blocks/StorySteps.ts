import type { Block } from 'payload';

export const StorySteps: Block = {
  slug: 'storySteps',
  interfaceName: 'StoryStepsBlock',
  labels: { singular: 'Process steps', plural: 'Process steps' },
  fields: [
    { name: 'heading', type: 'text', required: true },
    { name: 'anchorId', type: 'text', defaultValue: 'how' },
    {
      name: 'steps',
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
