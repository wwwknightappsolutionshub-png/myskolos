'use client';

import { useEffect, useState } from 'react';
import { BrandMark } from '@myskolos/ui';

type BrandAsset = { slot: string; mediaPath: string; altText: string; status: string };
type Testimonial = { quote: string; attribution: string; roleLabel: string; altText: string };

type Bundle = { brand?: BrandAsset[]; testimonials?: Testimonial[] };

function usePublishedBundle(): Bundle | null {
  const [bundle, setBundle] = useState<Bundle | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetch('/api/v1/public/marketing', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { brand: [], testimonials: [] }))
      .then((body: Bundle) => {
        if (!cancelled) setBundle(body);
      })
      .catch(() => {
        if (!cancelled) setBundle({ brand: [], testimonials: [] });
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return bundle;
}

export function PublicLogo({ size = 32 }: { size?: number }) {
  const bundle = usePublishedBundle();
  const logo = bundle?.brand?.find((row) => row.slot === 'primary_logo' && row.mediaPath);
  if (!logo) {
    return (
      <span className="mkt-mark" aria-hidden="true">
        <BrandMark size={size} />
      </span>
    );
  }
  return (
    <img
      className="mkt-mark"
      src={logo.mediaPath}
      alt={logo.altText || 'MySkolOS'}
      width={size}
      height={size}
    />
  );
}

export function PublishedTestimonials() {
  const bundle = usePublishedBundle();
  const rows = bundle?.testimonials ?? [];
  if (rows.length === 0) return null;
  return (
    <section aria-label="Published testimonials">
      <ul className="mkt-list">
        {rows.map((row) => (
          <li key={`${row.attribution}-${row.quote.slice(0, 24)}`}>
            <q>{row.quote}</q> — {row.attribution}
            {row.roleLabel ? `, ${row.roleLabel}` : ''}
          </li>
        ))}
      </ul>
    </section>
  );
}
