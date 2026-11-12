'use client';

import React, { useEffect, useRef, useState } from 'react';

export type PainCard = { title: string; body: string };

function columnsFor(width: number) {
  if (width < 640) return 1;
  if (width < 900) return 2;
  return 3;
}

export function PainCarouselClient({
  heading,
  cards,
  blockId,
}: {
  heading: string;
  cards: PainCard[];
  blockId?: string;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const windowRef = useRef<HTMLDivElement>(null);
  const indexRef = useRef(0);
  const maxIndexRef = useRef(0);
  const frameId = useRef(0);
  const [index, setIndex] = useState(0);
  const [columns, setColumns] = useState(3);
  const [paused, setPaused] = useState(false);
  const maxIndex = Math.max(0, cards.length - columns);
  maxIndexRef.current = maxIndex;

  function stepSize() {
    const track = windowRef.current;
    const card = track?.querySelector<HTMLElement>('.pain-card');
    if (!track || !card) return 0;
    return card.offsetWidth + 16;
  }

  function easeTo(left: number) {
    const track = windowRef.current;
    if (!track) return;
    cancelAnimationFrame(frameId.current);
    const start = track.scrollLeft;
    const delta = left - start;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || Math.abs(delta) < 1) {
      track.scrollLeft = left;
      return;
    }
    const duration = 640;
    const started = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      track.scrollLeft = start + delta * eased;
      if (progress < 1) frameId.current = requestAnimationFrame(tick);
    };
    frameId.current = requestAnimationFrame(tick);
  }

  function go(next: number, behavior: 'ease' | 'instant' = 'ease') {
    const clamped = Math.max(0, Math.min(maxIndexRef.current, next));
    indexRef.current = clamped;
    setIndex(clamped);
    const size = stepSize();
    if (!size) return;
    if (behavior === 'instant') {
      cancelAnimationFrame(frameId.current);
      if (windowRef.current) windowRef.current.scrollLeft = clamped * size;
      return;
    }
    easeTo(clamped * size);
  }

  function pauseAndSettle() {
    setPaused(true);
    const size = stepSize();
    const track = windowRef.current;
    if (!size || !track) return;
    const nearest = Math.max(0, Math.min(maxIndexRef.current, Math.round(track.scrollLeft / size)));
    indexRef.current = nearest;
    setIndex(nearest);
    easeTo(nearest * size);
  }

  useEffect(() => {
    const frame = frameRef.current;
    const track = windowRef.current;
    if (!frame || !track) return;
    const apply = () => {
      const width = frame.clientWidth;
      const nextColumns = columnsFor(width);
      const cardWidth = (width - 16 * (nextColumns - 1)) / nextColumns;
      track.querySelectorAll<HTMLElement>('.pain-card').forEach((card) => {
        card.style.flexBasis = `${cardWidth}px`;
        card.style.width = `${cardWidth}px`;
      });
      setColumns((current) => (current === nextColumns ? current : nextColumns));
      const size = cardWidth + 16;
      cancelAnimationFrame(frameId.current);
      track.scrollLeft = indexRef.current * size;
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [cards.length]);

  useEffect(() => {
    if (index > maxIndex) {
      indexRef.current = maxIndex;
      setIndex(maxIndex);
    }
  }, [index, maxIndex]);

  useEffect(() => {
    if (paused || maxIndex === 0) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => {
      go(indexRef.current >= maxIndexRef.current ? 0 : indexRef.current + 1);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [paused, maxIndex]);

  return (
    <section
      className="band pain-band"
      aria-roledescription="carousel"
      aria-labelledby="pain-heading"
      onMouseEnter={pauseAndSettle}
      onMouseLeave={() => setPaused(false)}
      onFocus={pauseAndSettle}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false);
      }}
    >
      <div className="band-inner">
        <div className="pain-head">
          <h2
            id="pain-heading"
            className="display section-title"
            data-cms-block={blockId}
            data-cms-field="heading"
          >
            {heading}
          </h2>
          <div className="pain-controls">
            <button
              type="button"
              className="pain-btn"
              onClick={() => go(indexRef.current <= 0 ? maxIndexRef.current : indexRef.current - 1)}
              aria-label="Previous"
            >
              ←
            </button>
            <button
              type="button"
              className="pain-btn"
              onClick={() => go(indexRef.current >= maxIndexRef.current ? 0 : indexRef.current + 1)}
              aria-label="Next"
            >
              →
            </button>
          </div>
        </div>
        <div className="pain-frame" ref={frameRef}>
          <div className="pain-window" ref={windowRef} tabIndex={0} aria-label={heading}>
            <div className="pain-track">
              {cards.map((card, cardIndex) => (
                <article className="pain-card" key={card.title} aria-label={`${cardIndex + 1} of ${cards.length}`}>
                  <h3 className="display" data-cms-block={blockId} data-cms-field={`cards.${cardIndex}.title`}>
                    {card.title}
                  </h3>
                  <p data-cms-block={blockId} data-cms-field={`cards.${cardIndex}.body`}>
                    {card.body}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
