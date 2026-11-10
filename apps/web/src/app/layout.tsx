import type { ReactNode } from 'react';

/**
 * Approach A: pass-through root.
 * Document shells live in route-group layouts:
 * - `(product)` school/platform UI
 * - `(marketing)` legacy static marketing pages
 * - `(cms)` Payload-driven public marketing
 * - `(payload)` Payload admin RootLayout
 */
export default function RootLayout({ children }: { children: ReactNode }) {
  return children;
}
