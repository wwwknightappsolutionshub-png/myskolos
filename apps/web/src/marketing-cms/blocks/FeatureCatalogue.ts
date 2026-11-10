import type { Block } from 'payload';

export const FeatureCatalogue: Block = {
  slug: 'featureCatalogue',
  interfaceName: 'FeatureCatalogueBlock',
  labels: { singular: 'Feature catalogue', plural: 'Feature catalogues' },
  fields: [
    { name: 'anchorId', type: 'text', defaultValue: 'catalogue' },
    {
      name: 'cards',
      type: 'array',
      minRows: 1,
      required: true,
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'body', type: 'textarea', required: true },
        { name: 'href', type: 'text', required: true },
        { name: 'linkLabel', type: 'text', defaultValue: 'Learn more →' },
      ],
    },
  ],
};
