'use client';

import React, { useEffect, useRef, useState } from 'react';

/** Locks the compare column to the full left copy column height (resize + font safe). */
export function HeroStoryGrid({
  copy,
  compare,
}: {
  copy: React.ReactNode;
  compare: React.ReactNode;
}) {
  const copyRef = useRef<HTMLDivElement>(null);
  const visualRef = useRef<HTMLDivElement>(null);
  const [copyHeight, setCopyHeight] = useState<number | undefined>(undefined);
  const [heightLock, setHeightLock] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 900px)');
    const syncMq = () => setHeightLock(!mq.matches);
    syncMq();
    mq.addEventListener('change', syncMq);
    return () => mq.removeEventListener('change', syncMq);
  }, []);

  useEffect(() => {
    const copyRoot = copyRef.current;
    if (!copyRoot) return;

    const measure = () => {
      if (!heightLock) {
        setCopyHeight(undefined);
        return;
      }
      const h = Math.round(copyRoot.getBoundingClientRect().height);
      if (h > 0) setCopyHeight(h);
    };

    const scheduleMeasure = () => {
      measure();
      window.requestAnimationFrame(measure);
    };

    scheduleMeasure();
    const ro = new ResizeObserver(scheduleMeasure);
    ro.observe(copyRoot);
    window.addEventListener('resize', scheduleMeasure);
    document.fonts?.ready?.then(scheduleMeasure).catch(() => undefined);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [heightLock]);

  return (
    <div className="hero-grid hero-grid--story">
      <div ref={copyRef} className="hero-copy hero-copy--story">
        {copy}
      </div>
      <div
        ref={visualRef}
        className={`hero-visual hero-visual--compare${heightLock && copyHeight != null ? ' hero-visual--height-locked' : ''}`}
        style={
          heightLock && copyHeight != null
            ? { height: `${copyHeight}px`, ['--hero-copy-h' as string]: `${copyHeight}px` }
            : undefined
        }
      >
        {compare}
      </div>
    </div>
  );
}