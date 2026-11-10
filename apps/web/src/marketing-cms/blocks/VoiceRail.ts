import type { Block } from 'payload';

export const VoiceRail: Block = {
  slug: 'voiceRail',
  interfaceName: 'VoiceRailBlock',
  labels: { singular: 'Voice rail', plural: 'Voice rails' },
  fields: [
    { name: 'anchorId', type: 'text', defaultValue: 'voices' },
    { name: 'kicker', type: 'text' },
    { name: 'heading', type: 'text', required: true },
    {
      name: 'quotes',
      type: 'array',
      minRows: 1,
      required: true,
      fields: [
        { name: 'quote', type: 'textarea', required: true },
        { name: 'attribution', type: 'text', required: true },
      ],
    },
  ],
};
