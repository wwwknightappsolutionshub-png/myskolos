'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';

/**
 * Titles fade and rise when they enter the viewport.
 * Requires `html.js` + `.section-rise` / `.is-risen` rules in landing.css.
 */
export function SectionRiseClient({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  useEffect(() => {
    document.documentElement.classList.add('js');

    let io: IntersectionObserver | null = null;

    // Defer one frame so client-hydrated section titles are in the DOM.
    const frame = window.requestAnimationFrame(() => {
      const titles = [
        ...document.querySelectorAll<HTMLElement>('main h2.display:not(.page-hero-title)'),
      ];
      if (!titles.length) return;

      titles.forEach((el) => {
        el.classList.remove('is-risen');
        el.classList.add('section-rise');
        el.style.removeProperty('--rise-delay');
      });

      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduceMotion || !('IntersectionObserver' in window)) {
        titles.forEach((el) => el.classList.add('is-risen'));
        return;
      }

      io = new IntersectionObserver(
        (entries) => {
          const visible = entries
            .filter((entry) => entry.isIntersecting)
            .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

          visible.forEach((entry, index) => {
            const el = entry.target as HTMLElement;
            el.style.setProperty('--rise-delay', `${index * 165}ms`);
            el.classList.add('is-risen');
            io?.unobserve(el);
          });
        },
        { threshold: 0.2, rootMargin: '0px 0px -8% 0px' },
      );

      titles.forEach((el) => io?.observe(el));
    });

    return () => {
      window.cancelAnimationFrame(frame);
      io?.disconnect();
    };
  }, [pathname]);

  return <>{children}</>;
}
