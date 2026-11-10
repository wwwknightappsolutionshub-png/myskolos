import {
  lexicalEditor,
  HeadingFeature,
  LinkFeature,
  InlineToolbarFeature,
  FixedToolbarFeature,
  BoldFeature,
  ItalicFeature,
  UnderlineFeature,
  ParagraphFeature,
  UnorderedListFeature,
  OrderedListFeature,
} from '@payloadcms/richtext-lexical';

/**
 * Lean Lexical config for Posts / richText blocks.
 * Avoids spreading all defaultFeatures (pulls heavy client chunks that Webpack SSR can break).
 */
export const marketingLexical = lexicalEditor({
  features: () => [
    ParagraphFeature(),
    HeadingFeature({ enabledHeadingSizes: ['h2', 'h3', 'h4'] }),
    BoldFeature(),
    ItalicFeature(),
    UnderlineFeature(),
    UnorderedListFeature(),
    OrderedListFeature(),
    LinkFeature(),
    InlineToolbarFeature(),
    FixedToolbarFeature(),
  ],
});
