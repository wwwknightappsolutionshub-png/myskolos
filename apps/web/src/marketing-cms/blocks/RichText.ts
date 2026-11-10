import type { Block } from 'payload';
import { marketingLexical } from '../editors/marketingLexical';

export const RichTextBlock: Block = {
  slug: 'richText',
  interfaceName: 'RichTextBlock',
  labels: { singular: 'Rich text', plural: 'Rich text' },
  fields: [
    {
      name: 'content',
      type: 'richText',
      required: true,
      editor: marketingLexical,
    },
  ],
};
