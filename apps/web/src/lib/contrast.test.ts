import assert from 'node:assert/strict';
import { test } from 'node:test';

function relativeLuminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) / 255;
  let g = ((n >> 8) & 255) / 255;
  let b = (n & 255) / 255;
  const f = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  r = f(r);
  g = f(g);
  b = f(b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg: string, bg: string): number {
  const L1 = relativeLuminance(fg);
  const L2 = relativeLuminance(bg);
  const hi = Math.max(L1, L2);
  const lo = Math.min(L1, L2);
  return (hi + 0.05) / (lo + 0.05);
}

test('brand text/control pairs meet WCAG 2.2 AA contrast floors', () => {
  const pairs: Array<[string, string, string, number]> = [
    ['ink on paper', '#0b1b2b', '#f3f6f9', 4.5],
    ['muted on paper', '#4a5d73', '#f3f6f9', 4.5],
    ['blue link on paper', '#004e89', '#f3f6f9', 4.5],
    ['white on primary button', '#ffffff', '#004e89', 4.5],
    ['nav link on navy', '#d7e7f4', '#00203f', 4.5],
    ['footer link on navy', '#b8d7ec', '#00203f', 4.5],
    ['danger on error surface', '#9b1c1c', '#fde8e8', 4.5],
    ['navy on info surface', '#00203f', '#e7f5fb', 4.5],
  ];
  for (const [label, fg, bg, floor] of pairs) {
    const ratio = contrastRatio(fg, bg);
    assert.ok(ratio >= floor, `${label}: ${ratio.toFixed(2)} < ${floor}`);
  }
});

test('cyan is not used as small text on pale paper (documented fail case)', () => {
  const ratio = contrastRatio('#007ea7', '#f3f6f9');
  assert.ok(
    ratio < 4.5,
    'cyan-on-paper remains below AA for normal text — do not use as body/link colour',
  );
});
