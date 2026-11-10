import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const dir = dirname(fileURLToPath(import.meta.url));

test('Bricolage Grotesque is self-hosted, not Google next/font', () => {
  const src = readFileSync(join(dir, 'fonts.ts'), 'utf8');
  assert.match(src, /next\/font\/local/);
  assert.match(src, /variable: '--font-display'/);
  assert.doesNotMatch(src, /Bricolage_Grotesque/);
  assert.doesNotMatch(src, /next\/font\/google/);
  assert.doesNotMatch(src, /Morganite/);
  const woff2 = join(dir, 'fonts', 'BricolageGrotesque-latin-wght.woff2');
  assert.ok(statSync(woff2).size > 20_000, 'woff2 must be a real font file, not an empty stub');
  assert.match(readFileSync(join(dir, 'fonts', 'OFL.txt'), 'utf8'), /SIL OPEN FONT LICENSE/i);
});

test('Anek Latin UI face is self-hosted OFL, not next/font/google', () => {
  const src = readFileSync(join(dir, 'fonts.ts'), 'utf8');
  assert.match(src, /AnekLatin-latin-wght\.ttf/);
  assert.match(src, /variable: '--font-ui'/);
  const ttf = join(dir, 'fonts', 'AnekLatin-latin-wght.ttf');
  assert.ok(statSync(ttf).size > 20_000, 'Anek TTF must be a real font file');
  assert.match(readFileSync(join(dir, 'fonts', 'Anek-OFL.txt'), 'utf8'), /SIL Open Font License/i);
});

test('product and marketing layouts apply Anek as the default html face', () => {
  const product = readFileSync(join(dir, '(product)', 'layout.tsx'), 'utf8');
  const marketing = readFileSync(join(dir, '(marketing)', 'layout.tsx'), 'utf8');
  const cms = readFileSync(join(dir, '(cms)', 'layout.tsx'), 'utf8');
  for (const src of [product, marketing, cms]) {
    assert.match(src, /fontBody\.variable/);
    assert.match(src, /fontDisplay\.variable/);
    assert.match(src, /fontBody\.className/);
  }
});

test('landing headings use --font-display, not a bare Bricolage family name', () => {
  const css = readFileSync(join(dir, '(cms)', 'landing.css'), 'utf8');
  assert.match(css, /--display:\s*var\(--font-display\)/);
  assert.match(css, /\.hero-heading[\s\S]*font-family:\s*var\(--display\)/);
  assert.match(css, /\.display[\s\S]*font-family:\s*var\(--display\)/);
  assert.doesNotMatch(
    css.replace(/\/\*[\s\S]*?\*\//g, ''),
    /font-family:\s*"Bricolage Grotesque"/,
  );
  assert.match(css, /font-family:\s*var\(--font-display\)\s*!important/);
});
