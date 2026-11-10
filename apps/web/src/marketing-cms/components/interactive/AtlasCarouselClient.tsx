'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';

type Lane = {
  id?: string | null;
  lane?: string | null;
  title?: string | null;
  body?: string | null;
  tone?: 'paper' | 'feature' | 'ink' | null;
};

const toneClass = (tone?: string | null) => {
  if (tone === 'feature') return 'atlas-row--feature';
  if (tone === 'ink') return 'atlas-row--ink';
  return 'atlas-row--paper';
};

function laneKey(lane?: string | null) {
  return (lane || '').trim().toLowerCase().replace(/\s+/g, '-');
}

function AtlasLaneGlyph({ lane }: { lane?: string | null }) {
  const key = laneKey(lane);
  const common = {
    viewBox: '0 0 64 64',
    fill: 'none',
    'aria-hidden': true as const,
  };

  let art: React.ReactNode;
  switch (key) {
    case 'admission':
      art = (
        <>
          <rect x="14" y="10" width="28" height="36" rx="3" stroke="currentColor" strokeWidth="2.2" />
          <path d="M20 20h16M20 28h16M20 36h10" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="44" cy="44" r="10" fill="currentColor" opacity="0.14" />
          <path
            d="M39 44l3.2 3.2L50 39.4"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );
      break;
    case 'class-work':
      art = (
        <>
          <rect x="10" y="14" width="34" height="26" rx="3" stroke="currentColor" strokeWidth="2.2" />
          <path d="M16 22h22M16 28h18M16 34h12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          <path
            d="M38 40l8 10 10-16"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="48" cy="18" r="5" fill="currentColor" opacity="0.16" />
        </>
      );
      break;
    case 'family':
      art = (
        <>
          <circle cx="24" cy="22" r="7" stroke="currentColor" strokeWidth="2.2" />
          <path
            d="M12 46c1.5-8 6.2-12 12-12s10.5 4 12 12"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="44" cy="24" r="5.5" stroke="currentColor" strokeWidth="2.2" />
          <path
            d="M36 46c1-6 4.2-9 8-9s7 3 8 9"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M30 18c8-8 20-2 18 8"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.55"
          />
        </>
      );
      break;
    case 'people':
      art = (
        <>
          <rect x="16" y="12" width="32" height="40" rx="4" stroke="currentColor" strokeWidth="2.2" />
          <circle cx="32" cy="26" r="6" stroke="currentColor" strokeWidth="2.2" />
          <path d="M22 46c1.8-7 5.8-10 10-10s8.2 3 10 10" stroke="currentColor" strokeWidth="2.2" />
          <rect x="38" y="38" width="12" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.8" />
          <path d="M41 44h6M44 41v6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </>
      );
      break;
    case 'store':
      art = (
        <>
          <path
            d="M14 24l4-10h28l4 10v26a3 3 0 0 1-3 3H17a3 3 0 0 1-3-3V24z"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path d="M14 24h36" stroke="currentColor" strokeWidth="2.2" />
          <path d="M26 30v16M38 30v16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="48" cy="18" r="4.5" fill="currentColor" opacity="0.16" />
        </>
      );
      break;
    case 'branches':
      art = (
        <>
          <rect x="10" y="14" width="18" height="14" rx="2" stroke="currentColor" strokeWidth="2.2" />
          <rect x="36" y="14" width="18" height="14" rx="2" stroke="currentColor" strokeWidth="2.2" />
          <rect x="10" y="36" width="18" height="14" rx="2" stroke="currentColor" strokeWidth="2.2" />
          <rect x="36" y="36" width="18" height="14" rx="2" stroke="currentColor" strokeWidth="2.2" />
          <path d="M28 21h8M19 28v8M45 28v8M28 43h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </>
      );
      break;
    default:
      art = (
        <>
          <circle cx="32" cy="32" r="16" stroke="currentColor" strokeWidth="2.2" />
          <circle cx="32" cy="32" r="5" fill="currentColor" />
        </>
      );
  }

  return (
    <span className="atlas-glyph" aria-hidden="true">
      <svg {...common}>{art}</svg>
    </span>
  );
}

export function AtlasCarouselClient({
  anchorId,
  kicker,
  heading,
  lede,
  lanes,
}: {
  anchorId?: string | null;
  kicker?: string | null;
  heading: string;
  lede?: string | null;
  lanes: Lane[];
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLOListElement>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const touchStartX = useRef(0);
  const touchDeltaX = useRef(0);
  const durationMs = 5000;

  const goTo = useCallback(
    (next: number) => {
      const len = lanes.length || 1;
      setIndex(((next % len) + len) % len);
    },
    [lanes.length],
  );

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) setPlaying(false);
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    const slides = track?.querySelectorAll<HTMLElement>('[data-atlas-slide]');
    if (!track || !slides?.length) return;
    const offset = slides[index].offsetLeft - slides[0].offsetLeft;
    track.style.transform = `translate3d(${-offset}px, 0, 0)`;
  }, [index, lanes.length]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => goTo(index + 1), durationMs);
    return () => window.clearInterval(timer);
  }, [playing, index, goTo]);

  return (
    <section className="atlas-section" id={anchorId || 'whole'} aria-labelledby="whole-heading">
      <div className="band-inner atlas-shell">
        <div className="atlas-intro">
          {kicker ? <p className="kicker kicker-on-dark">{kicker}</p> : null}
          <h2 id="whole-heading" className="display atlas-title">
            {heading}
          </h2>
          {lede ? <p className="lede atlas-lede">{lede}</p> : null}
        </div>

        <div
          className={`atlas-stage${playing ? ' is-playing' : ''}`}
          data-atlas-carousel
          ref={rootRef}
          style={{ ['--atlas-duration' as string]: `${durationMs}ms` }}
        >
          <div className="atlas-toolbar">
            <div className="atlas-tabs" role="tablist" aria-label="School lanes">
              {lanes.map((lane, i) => (
                <button
                  key={lane.id || i}
                  type="button"
                  className={`atlas-tab${i === index ? ' is-active' : ''}`}
                  role="tab"
                  aria-selected={i === index}
                  onClick={() => goTo(i)}
                >
                  {lane.lane}
                </button>
              ))}
            </div>
          </div>

          <div
            className="atlas-viewport"
            tabIndex={0}
            aria-roledescription="carousel"
            aria-label="Whole school lanes"
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight') {
                event.preventDefault();
                goTo(index + 1);
              }
              if (event.key === 'ArrowLeft') {
                event.preventDefault();
                goTo(index - 1);
              }
            }}
            onTouchStart={(event) => {
              touchStartX.current = event.changedTouches[0]?.clientX || 0;
              touchDeltaX.current = 0;
            }}
            onTouchMove={(event) => {
              touchDeltaX.current = (event.changedTouches[0]?.clientX || 0) - touchStartX.current;
            }}
            onTouchEnd={() => {
              if (Math.abs(touchDeltaX.current) < 48) return;
              goTo(touchDeltaX.current < 0 ? index + 1 : index - 1);
            }}
          >
            <ol className="atlas-register" data-atlas-track ref={trackRef}>
              {lanes.map((lane, i) => (
                <li
                  key={lane.id || i}
                  className={`atlas-row ${toneClass(lane.tone)}${i === index ? ' is-active' : ''}`}
                  style={{ ['--i' as string]: i }}
                  data-atlas-slide
                  aria-label={`${i + 1} of ${lanes.length}`}
                >
                  <span className="atlas-index" aria-hidden="true">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <div className="atlas-copy">
                    <p className="atlas-lane">{lane.lane}</p>
                    <h3 className="display">{lane.title}</h3>
                    <p>{lane.body}</p>
                  </div>
                  <AtlasLaneGlyph lane={lane.lane} />
                </li>
              ))}
            </ol>
          </div>
          <div className="atlas-progress" data-atlas-progress aria-hidden="true" />
          <p className="sr-only" data-atlas-status aria-live="polite">
            Lane {index + 1} of {lanes.length}
          </p>
        </div>
      </div>
    </section>
  );
}
