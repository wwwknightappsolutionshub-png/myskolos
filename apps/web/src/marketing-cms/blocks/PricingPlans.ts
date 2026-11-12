import type { Block } from 'payload';

export const PricingPlans: Block = {
  slug: 'pricingPlans',
  interfaceName: 'PricingPlansBlock',
  labels: { singular: 'Pricing plans', plural: 'Pricing plans' },
  fields: [
    { name: 'anchorId', type: 'text', defaultValue: 'pricing' },
    { name: 'kicker', type: 'text' },
    { name: 'heading', type: 'text', required: true },
    { name: 'headingEmphasis', type: 'text' },
    { name: 'lede', type: 'textarea' },
    {
      name: 'plans',
      type: 'array',
      minRows: 1,
      required: true,
      fields: [
        { name: 'plan', type: 'relationship', relationTo: 'price-plans' },
        { name: 'planCode', type: 'text' },
        { name: 'eyebrow', type: 'text' },
        { name: 'name', type: 'text' },
        { name: 'priceTerm', type: 'text' },
        { name: 'priceYear', type: 'text' },
        { name: 'cap', type: 'text' },
        { name: 'featured', type: 'checkbox', defaultValue: false },
        {
          name: 'features',
          type: 'array',
          fields: [
            { name: 'text', type: 'text', required: true },
            { name: 'missing', type: 'checkbox', defaultValue: false },
          ],
        },
        { name: 'ctaLabel', type: 'text' },
        { name: 'ctaHref', type: 'text' },
        { name: 'note', type: 'text' },
      ],
    },
  ],
};
