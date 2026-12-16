import type { ReactNode } from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Platform welcome',
  robots: { index: false, follow: false },
};

export default function EngineWelcomeLayout({ children }: { children: ReactNode }) {
  return children;
}