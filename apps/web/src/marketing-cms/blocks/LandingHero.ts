import type { Block } from 'payload';

/** Home hero with pulse lanes — Approach A portable. */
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
      minRows: 1,
      maxRows: 4,
      fields: [
        { name: 'label', type: 'text', required: true },
        { name: 'detail', type: 'textarea', required: true },
      ],
    },
    { name: 'caption', type: 'text' },
  ],
};
