import type { ReactNode } from 'react';

/** Shared chrome for Teaching Scheme–style Learning library pages (not register tables). */
export function LearningLibraryShell({
  kicker = 'Learning library',
  title,
  lede,
  children,
}: {
  kicker?: string;
  title: string;
  lede: string;
  children: ReactNode;
}) {
  return (
    <div className="ms-tsch-page">
      <header className="ms-tsch-hero">
        <div className="ms-tsch-hero-inner">
          <p className="ms-tsch-kicker">{kicker}</p>
          <h1>{title}</h1>
          <p className="ms-tsch-lede">{lede}</p>
        </div>
      </header>
      <div className="ms-tsch-column">{children}</div>
    </div>
  );
}
