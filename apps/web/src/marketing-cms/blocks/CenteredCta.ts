import type { Block } from 'payload';

export const CenteredCta: Block = {
  slug: 'centeredCta',
  interfaceName: 'CenteredCtaBlock',
  labels: { singular: 'Centered CTA', plural: 'Centered CTAs' },
  fields: [
    {
      name: 'heading',
      type: 'text',
      required: true,
    },
    {
      name: 'body',
      type: 'textarea',
    },
    {
      name: 'buttonLabel',
      type: 'text',
    },
    {
      name: 'buttonHref',
      type: 'text',
    },
    {
      name: 'buttonStyle',
      type: 'select',
      defaultValue: 'light',
      options: [
        { label: 'Light', value: 'light' },
        { label: 'On dark', value: 'onDark' },
      ],
    },
  ],
};
