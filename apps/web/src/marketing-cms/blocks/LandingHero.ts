import type { Block } from 'payload';

/** Home hero v6 — copy left, before/after compare story right (`HeroCompareStory`). */
export const LandingHero: Block = {
  slug: 'landingHero',
  interfaceName: 'LandingHeroBlock',
  labels: { singular: 'Landing hero', plural: 'Landing heroes' },
  fields: [
    { name: 'eyebrow', type: 'text' },
    { name: 'lineOne', type: 'text', required: true },
    { name: 'lineTwo', type: 'text', required: true },
    { name: 'brandInLineTwo', type: 'checkbox', defaultValue: true, label: 'Show brand mark on line two' },
    { name: 'support', type: 'textarea', required: true },
    { name: 'primaryCtaLabel', type: 'text' },
    { name: 'primaryCtaHref', type: 'text' },
    { name: 'secondaryCtaLabel', type: 'text' },
    { name: 'secondaryCtaHref', type: 'text' },
    { name: 'micro', type: 'text' },
    {
      name: 'trustItems',
      type: 'array',
      fields: [{ name: 'text', type: 'text', required: true }],
    },
    {
      name: 'lanes',
      type: 'array',
      maxRows: 4,
      admin: {
        description:
          'Legacy pulse-diagram lanes (pre–v6). Unused in render; safe to leave empty.',
      },
      fields: [
        { name: 'label', type: 'text', required: true },
        { name: 'detail', type: 'textarea', required: true },
      ],
    },
    {
      name: 'caption',
      type: 'text',
      admin: {
        description: 'Legacy pulse caption. v6 uses the fixed compare footnote in code.',
      },
    },
  ],
};
