import type { Block } from 'payload';

/** Portable block — later Approach A: move to packages/marketing-blocks. */
export const PageHero: Block = {
  slug: 'pageHero',
  interfaceName: 'PageHeroBlock',
  labels: { singular: 'Page hero', plural: 'Page heroes' },
  fields: [
    { name: 'eyebrow', type: 'text' },
    { name: 'title', type: 'text', required: true },
    { name: 'lede', type: 'textarea' },
    { name: 'breadcrumbLabel', type: 'text', admin: { description: 'Optional current crumb (parent is Home).' } },
    { name: 'primaryCtaLabel', type: 'text' },
    { name: 'primaryCtaHref', type: 'text' },
    { name: 'secondaryCtaLabel', type: 'text' },
    { name: 'secondaryCtaHref', type: 'text' },
  ],
};
