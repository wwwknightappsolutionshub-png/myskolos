import type { ReactNode } from 'react';
import '../globals.css';
import './school-site.css';
import { fontBody, fontDisplay } from '../fonts';

export default function SchoolSiteLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${fontBody.variable} ${fontDisplay.variable} ${fontBody.className}`}>
      <body>{children}</body>
    </html>
  );
}
