import type { Block } from 'payload';

/** Browser-only calculator embed — nothing posts to a server. */
export const FreeToolEmbed: Block = {
  slug: 'freeToolEmbed',
  interfaceName: 'FreeToolEmbedBlock',
  labels: { singular: 'Free tool embed', plural: 'Free tool embeds' },
  fields: [
    {
      name: 'tool',
      type: 'select',
      required: true,
      options: [
        { label: 'Student results calculator', value: 'results' },
        { label: 'School fees calculator', value: 'fees' },
      ],
    },
  ],
};
