import localFont from 'next/font/local';

/**
 * Canonical MySkolOS faces (owner 2026-11-06): self-hosted SIL OFL only.
 * Anek Latin — default UI / body (`--font-ui`).
 * Bricolage Grotesque — display headings (`--font-display`).
 * CSS must use those variables, never a bare family name string.
 */
export const fontDisplay = localFont({
  src: './fonts/BricolageGrotesque-latin-wght.woff2',
  variable: '--font-display',
  display: 'swap',
  weight: '200 800',
  preload: true,
});

export const fontBody = localFont({
  src: './fonts/AnekLatin-latin-wght.ttf',
  variable: '--font-ui',
  display: 'swap',
  weight: '100 800',
  preload: true,
});
